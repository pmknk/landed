// @landed/web-pages: what the app's routes may import from the pages package — a page in its
// sandboxed frame, a worker's Pages tab, the Inbox's approvals, the pages in the navigation
// (ADR 0017), the page entity and the package's messages.
export { PageViewPage, type PageViewPageProps } from './pages/page-view';
export { WorkerPagesPanel, type WorkerPagesPanelProps } from './widgets/worker-pages';
export { PageApprovals, usePendingPages } from './widgets/page-approvals';
export { usePageNavigation, type PageNavigation } from './widgets/page-navigation';
export { PageFrame, type PageFrameProps } from './features/page-frame';
export { AddPageDialog, type AddPageDialogProps } from './features/add-page';
export { pageQueries, PAGE_ICON } from './entities/page';
export { pagePath, workerPagesPath } from './shared/config/page-paths';
export { PAGES_NAMESPACE, pagesMessages } from './shared/i18n/pages-messages';
