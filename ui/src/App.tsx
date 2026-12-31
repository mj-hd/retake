import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ActiveCanvasPane from './ActiveCanvasPane.tsx';
import type { SceneView } from './CodeScene.tsx';
import Topbar from './Topbar.tsx';
import DiffTabs from './DiffTabs.tsx';
import ReviewCommunication from './ReviewCommunication.tsx';
import ReviewComplete from './ReviewComplete.tsx';
import { RecoveryNotice, useReviewActivity } from './ReviewStatus.tsx';
import ReviewSidebar from './ReviewSidebar.tsx';
import ScreenNav from './ScreenNav.tsx';
import { formatDateTime, messages } from './i18n.ts';
import { useReviewStore } from './reviewStore.ts';
import { cancelReview, closeReviewWindow, fetchReview, submitReview, validateReviewToken } from './reviewApi.ts';
import { useCanvasView } from './useCanvasView.ts';
import {
  activeGroupIndex,
  deriveReviewPresentation,
  filterAnnotationsForSnapshots,
  groupSnapshots,
  isLatestRevisionComplete,
  selectionCenter,
  snapshotGroupIndex,
  supportedDiffModes,
} from './reviewModel.ts';
import { clampZoom } from './geometry.ts';
import type { Annotation, Snapshot } from './types.ts';

const narrowWorkspace = window.matchMedia('(max-width: 820px)');
const launchParams = new URLSearchParams(location.hash.slice(1));
type SidebarMode = 'closed' | 'docked' | 'overlay';
const initialSidebar = (): SidebarMode => (narrowWorkspace.matches ? 'closed' : 'docked');

export default function App() {
  const [sidebar, setSidebar] = useState<SidebarMode>(initialSidebar);
  const sidebarOpen = sidebar !== 'closed';
  useEffect(() => {
    const resize = () => setSidebar(initialSidebar());
    const dismiss = (event: KeyboardEvent) => {
      if (narrowWorkspace.matches && event.key === 'Escape' && !event.isComposing) setSidebar('closed');
    };
    narrowWorkspace.addEventListener('change', resize);
    document.addEventListener('keydown', dismiss);
    return () => {
      narrowWorkspace.removeEventListener('change', resize);
      document.removeEventListener('keydown', dismiss);
    };
  }, []);
  const closeNarrowSidebar = useCallback(() => {
    if (narrowWorkspace.matches) setSidebar('closed');
  }, []);
  const locale = useReviewStore((state) => state.locale);
  const review = useReviewStore((state) => state.review);
  const selectedRevision = useReviewStore((state) => state.selectedRevision);
  const selectedGroup = useReviewStore((state) => state.selectedGroup);
  const diffMode = useReviewStore((state) => state.diffMode);
  const annotations = useReviewStore((state) => state.annotations);
  const active = useReviewStore((state) => state.active);
  const status = useReviewStore((state) => state.status);
  const [viewingFeedback, setViewingFeedback] = useState(false);
  const [autoClose, setAutoClose] = useState(launchParams.get('owned') === '1');
  const showCompletion = status === 'finished' && !viewingFeedback;
  const [pollError, setPollError] = useState('');
  const [actionError, setActionError] = useState('');
  const error = actionError || pollError;
  const { quiet, awaitingAI } = useReviewActivity(review, status, error);
  const setReview = useReviewStore((state) => state.setReview);
  const setSelectedRevision = useReviewStore((state) => state.setSelectedRevision);
  const setSelectedGroup = useReviewStore((state) => state.setSelectedGroup);
  const setDiffMode = useReviewStore((state) => state.setDiffMode);
  const setSidebarTab = useReviewStore((state) => state.setSidebarTab);
  const setAnnotations = useReviewStore((state) => state.setAnnotations);
  const clearDrafts = useReviewStore((state) => state.clearDrafts);
  const hasDraft = useReviewStore((state) => Object.values(state.drafts).some((draft) => draft.comment.trim()));
  const setActive = useReviewStore((state) => state.setActive);
  const setZoom = useReviewStore((state) => state.setZoom);
  const setStatus = useReviewStore((state) => state.setStatus);
  const t = messages[locale];
  const sceneViews = useRef<Record<string, SceneView>>({});
  const latestRevisionRef = useRef(1);
  const reviewLoadedRef = useRef(false);
  const captureAnnotationsRef = useRef<Annotation[]>([]);
  const pinRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const sceneFocus = useRef<Record<string, (x: number, y: number) => void>>({});
  const tokenRef = useRef(launchParams.get('token'));

  const {
    displayedSnapshots,
    latestRevision,
    isCapturing,
    renderedSnapshots,
    comparison,
    editable,
    visibleAnnotations,
    canCompare,
  } = useMemo(
    () =>
      deriveReviewPresentation({
        review,
        selectedRevision,
        status,
        diffMode,
        annotations,
        capturedAnnotations: captureAnnotationsRef.current,
      }),
    [review, selectedRevision, status, diffMode, annotations],
  );
  const groups = useMemo(() => groupSnapshots(renderedSnapshots), [renderedSnapshots]);
  const navigationGroups = useMemo(() => groups.map((group) => group.levels), [groups]);
  const activeGroup = activeGroupIndex(selectedGroup, navigationGroups.length);
  const activeSnapshotGroup = groups[activeGroup];
  const activeSnapshot = activeSnapshotGroup?.levels[0];
  const availableDiffModes = supportedDiffModes(activeSnapshot);
  const showingDiff = canCompare && diffMode !== 'off' && availableDiffModes.includes(diffMode);
  // The provisional revision carries the loading display. Until the server
  // accepts a submission, the revision being sent shows it instead.
  const loading = isCapturing || status === 'submitting';
  const selectedRevisionData = review?.revisions?.find((revision) => revision.number === selectedRevision);
  const revisionLabel = selectedRevisionData ? formatDateTime(selectedRevisionData.created_at, locale) : '';
  const {
    canvasRef,
    gridRef,
    restoringView,
    rememberCanvasView,
    beginViewTransition,
    finishViewTransition,
    fitSnapshot,
  } = useCanvasView({
    selectedRevision,
    activeGroup,
    isCapturing,
    groupsKey: showCompletion ? '' : groups.flatMap((group) => group.levels.map((snapshot) => snapshot.id)).join(':'),
  });

  useEffect(() => {
    const rid = location.pathname.split('/').filter(Boolean).pop();
    if (!rid) {
      setPollError(t.missingReviewId);
      return;
    }
    const token = tokenRef.current;
    const controller = new AbortController();
    const refresh = () => {
      const { review, status } = useReviewStore.getState();
      if (status === 'submitting' || status === 'cancelled' || status === 'finished') return;
      // A later poll, reply, or submission may have committed newer state.
      const isCurrent = () => {
        const current = useReviewStore.getState();
        return !controller.signal.aborted && current.review === review && current.status === status;
      };
      return fetchReview(rid, token, controller.signal)
        .then((data) => {
          if (!isCurrent()) return;
          setPollError('');
          const latest = data.revisions?.[data.revisions.length - 1]?.number ?? 1;
          const previousLatest = latestRevisionRef.current;
          const firstLoad = !reviewLoadedRef.current;
          const revisionComplete = isLatestRevisionComplete(data);
          const hasNewRevision = !firstLoad && latest > previousLatest && revisionComplete;
          if (hasNewRevision) beginViewTransition();
          // Move on only when a frame or capture first appears, so that history
          // opened while waiting is not pulled back by every poll.
          const arrived = hasNewRevision || latest > (review?.revisions?.[review.revisions.length - 1]?.number ?? 1);
          setSelectedRevision((current) => {
            if (firstLoad || current >= latest || (arrived && current === previousLatest)) return latest;
            return current;
          });
          if (hasNewRevision) {
            setDiffMode('off');
            setSidebarTab('comments');
            setAnnotations([]);
            clearDrafts();
            setActive(null);
          }
          const lastIsProvisional = (data.revisions?.[data.revisions.length - 1]?.snapshots.length ?? 1) === 0;
          latestRevisionRef.current = data.status === 'updating' || lastIsProvisional ? latest - 1 : latest;
          reviewLoadedRef.current = true;
          if (data.annotations && data.status !== 'pending') {
            setAnnotations(data.annotations);
            captureAnnotationsRef.current = data.annotations;
            setActionError('');
          }
          setReview(data);
          setStatus(data.status === 'pending' ? 'ready' : data.status);
          if (token) {
            validateReviewToken(rid, token).then(
              () => history.replaceState(null, '', location.pathname),
              () => undefined,
            );
          }
        })
        .catch((err) => {
          if (isCurrent()) setPollError(String(err));
        });
    };
    void refresh();
    // Keep questions and revisions live even while the review is still pending.
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 2500);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!editable) return;
    setAnnotations((current) => {
      const valid = filterAnnotationsForSnapshots(current, displayedSnapshots);
      return valid.length === current.length ? current : valid;
    });
  }, [displayedSnapshots, editable, setAnnotations]);

  const rememberOnScroll = useCallback(() => {
    if (!restoringView.current) rememberCanvasView();
  }, [rememberCanvasView, restoringView]);

  const submit = useCallback(async () => {
    if (!review || !editable || hasDraft) return;
    const validAnnotations = filterAnnotationsForSnapshots(annotations, displayedSnapshots);
    if (!validAnnotations.length) {
      if (annotations.length) setAnnotations(validAnnotations);
      return;
    }
    setActionError('');
    setStatus('submitting');
    try {
      const saved = await submitReview(review.review_id, tokenRef.current, validAnnotations);
      captureAnnotationsRef.current = saved;
      // Mirror the server's empty provisional revision so the loading display
      // does not drop out until the next poll.
      const revisions = review.revisions ?? [];
      const provisional = latestRevision + 1;
      setReview({
        ...review,
        status: 'submitted',
        annotations: saved,
        activity: review.activity && { ...review.activity, delivered: false },
        revisions: [...revisions, { number: provisional, created_at: new Date().toISOString(), snapshots: [] }],
        feedback: [...(review.feedback ?? []), { number: latestRevision, annotations: saved }],
      });
      setSelectedRevision(provisional);
      setAnnotations(saved);
      setActive(null);
      setStatus('submitted');
      setPollError('');
      clearDrafts();
    } catch (err) {
      setActionError(String(err));
      setStatus('ready');
    }
  }, [
    annotations,
    clearDrafts,
    displayedSnapshots,
    editable,
    hasDraft,
    latestRevision,
    review,
    setActive,
    setAnnotations,
    setReview,
    setSelectedRevision,
    setStatus,
  ]);

  const closeReview = useCallback(async () => {
    if (!review) return;
    setActionError('');
    try {
      await cancelReview(review.review_id);
      setPollError('');
      setStatus('cancelled');
    } catch (err) {
      setActionError(String(err));
    }
  }, [review, setStatus]);

  const closeWindow = useCallback(() => {
    if (!review) return;
    setAutoClose(false);
    void closeReviewWindow(review.review_id, tokenRef.current).then(
      () => window.close(),
      () => window.close(),
    );
  }, [review]);
  const viewFeedback = () => {
    setAutoClose(false);
    setActive(null);
    setSelectedRevision(latestRevision);
    setDiffMode('off');
    setSidebarTab('comments');
    setSidebar(narrowWorkspace.matches ? 'overlay' : 'docked');
    setViewingFeedback(true);
  };

  const assetSrc = useCallback(
    (snapshot: Snapshot) =>
      `${snapshot.asset_url}${tokenRef.current ? `?token=${encodeURIComponent(tokenRef.current)}` : ''}`,
    [],
  );

  const activateAnnotation = useCallback(
    (index: number) => {
      setSidebarTab('comments');
      setActive(active === index ? null : index);
      requestAnimationFrame(() =>
        document
          .querySelector(`[data-comment-index="${index}"]`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }),
      );
    },
    [active, setActive, setSidebarTab],
  );

  const focusAnnotation = useCallback(
    (index: number, annotation: Annotation) => {
      const target = renderedSnapshots.find((snapshot) => snapshot.id === annotation.snapshot_id);
      const { x, y } = selectionCenter(annotation.selection);
      const neededZoom = (target?.zoom_level ?? 0) > 0 ? 1.8 : 1;
      const groupIndex = snapshotGroupIndex(renderedSnapshots, target);
      if (groupIndex >= 0) setSelectedGroup(groupIndex);
      setZoom((current) => clampZoom(current < neededZoom ? neededZoom : current));
      setActive(index);
      if (target?.scene_url) {
        window.setTimeout(() => sceneFocus.current[target.id]?.(x, y), 100);
      } else {
        requestAnimationFrame(() =>
          window.setTimeout(
            () => pinRefs.current[index]?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' }),
            80,
          ),
        );
      }
    },
    [renderedSnapshots, setActive, setSelectedGroup, setZoom],
  );

  return (
    <div className="app-shell">
      <Topbar
        showCompletion={showCompletion}
        awaitingAI={awaitingAI}
        onCloseWindow={closeWindow}
        editable={editable}
        hasDraft={hasDraft}
        onBeforeZoom={beginViewTransition}
        onFit={activeSnapshot && !activeSnapshot.scene_url && !showingDiff ? fitSnapshot : undefined}
        onSubmit={submit}
        onClose={closeReview}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebar(sidebarOpen ? 'closed' : narrowWorkspace.matches ? 'overlay' : 'docked')}
      />

      <RecoveryNotice error={error} quiet={quiet} />
      {!review ? (
        <main className="loading-state">{t.status.loading}…</main>
      ) : showCompletion ? (
        <ReviewComplete review={review} onViewFeedback={viewFeedback} onClose={closeWindow} autoClose={autoClose} />
      ) : (
        <main className="workspace">
          <section className="canvas-area" ref={canvasRef} aria-label={t.review}>
            {revisionLabel && (
              <div className="revision-header">
                <span className="revision-date" title={revisionLabel}>
                  {revisionLabel}
                </span>
                {status === 'finished' ? (
                  <button className="summary-link" onClick={() => setViewingFeedback(false)}>
                    ✓ {t.finished} ›
                  </button>
                ) : (
                  selectedRevisionData?.message && (
                    <span
                      key={selectedRevision}
                      className="revision-message"
                      role="status"
                      title={selectedRevisionData.message}
                    >
                      {selectedRevisionData.message}
                    </span>
                  )
                )}
                <span className="revision-badge">
                  {selectedRevision === latestRevision ? t.latest : `${selectedRevision} / ${latestRevision}`}
                </span>
              </div>
            )}
            <ScreenNav groups={navigationGroups} assetSrc={assetSrc} onBeforeChange={beginViewTransition} />
            <div className="canvas-grid" ref={gridRef} onScrollCapture={rememberOnScroll}>
              <ReviewCommunication loading={loading} awaitingAI={awaitingAI} token={tokenRef.current} />

              {activeSnapshotGroup && (
                <ActiveCanvasPane
                  key={activeSnapshotGroup.key}
                  group={activeSnapshotGroup}
                  groupIndex={activeGroup}
                  comparison={comparison}
                  visibleAnnotations={visibleAnnotations}
                  showingDiff={showingDiff}
                  isCapturing={loading}
                  editable={editable}
                  token={tokenRef.current ?? ''}
                  pinRefs={pinRefs}
                  sceneFocus={sceneFocus}
                  sceneViews={sceneViews}
                  assetSrc={assetSrc}
                  onActivateAnnotation={activateAnnotation}
                  onImageLoad={finishViewTransition}
                />
              )}
              {loading && (
                <div className="capture-surface-effects" aria-hidden="true">
                  <span className="capture-shimmer" />
                  <span className="capture-border" />
                </div>
              )}
            </div>
          </section>

          <div
            className="sidebar-backdrop"
            hidden={sidebar !== 'overlay'}
            aria-hidden="true"
            onClick={closeNarrowSidebar}
          />
          <ReviewSidebar
            open={sidebarOpen}
            onNavigate={closeNarrowSidebar}
            visibleAnnotations={visibleAnnotations}
            snapshots={renderedSnapshots}
            latestRevision={latestRevision}
            editable={editable}
            onBeforeViewChange={beginViewTransition}
            onFocusAnnotation={focusAnnotation}
          />
        </main>
      )}
      {review && !showCompletion && (
        <DiffTabs canCompare={canCompare} supportedModes={availableDiffModes} onBeforeChange={beginViewTransition} />
      )}
    </div>
  );
}
