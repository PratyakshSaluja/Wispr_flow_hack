import { useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { pageFromPath, PAGE_PATH } from './query';
import { Campaigns } from './pages/Campaigns';
import { Home } from './pages/Home';
import { Inventory } from './pages/Inventory';
import { Journeys } from './pages/Journeys';
import { ListPage } from './pages/ListPage';
import { Overview } from './pages/Overview';
import { Report } from './pages/Report';
import { Returns } from './pages/Returns';
import { Cart } from './pages/Cart';
import { HelpSheet } from './ui/HelpSheet';
import { OrderPanel } from './ui/OrderPanel';
import { Rail } from './ui/Rail';
import { ToastProvider } from './ui/Toast';
import { useVoice, VoiceProvider } from './ui/voice';

const TITLES = {
  overview: 'Overview',
  orders: 'Orders',
  deliveries: 'Deliveries',
  inventory: 'Inventory',
  campaigns: 'Campaigns',
  report: 'Daily report',
  journeys: 'Journeys',
  returns: 'Returns and exchanges',
  cart: 'Cart analytics',
} as const;

function Shell() {
  const location = useLocation();
  const page = pageFromPath(location.pathname);
  const panelOpen = new URLSearchParams(location.search).has('order');
  const { listening } = useVoice();

  // The live-mic dot in the tab title is part of making always-listening impossible to miss.
  useEffect(() => {
    document.title = `${listening ? '● ' : ''}${TITLES[page]} | Brik Voice`;
  }, [page, listening]);

  // New screen: start at the top. Filter changes on the same screen keep the scroll position.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  return (
    <div className={`app${panelOpen ? ' has-panel' : ''}`}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <Rail />
      <main id="main" className={`main main-${page}`}>
        <Routes>
          <Route path={PAGE_PATH.overview} element={<Overview />} />
          <Route path={PAGE_PATH.orders} element={<ListPage key="orders" page="orders" />} />
          <Route path={PAGE_PATH.deliveries} element={<ListPage key="deliveries" page="deliveries" />} />
          <Route path={PAGE_PATH.inventory} element={<Inventory />} />
          <Route path={PAGE_PATH.campaigns} element={<Campaigns />} />
          <Route path={PAGE_PATH.report} element={<Report />} />
          <Route path={PAGE_PATH.journeys} element={<Journeys />} />
          <Route path={PAGE_PATH.returns} element={<Returns />} />
          <Route path={PAGE_PATH.cart} element={<Cart />} />
          <Route path="*" element={<Overview />} />
        </Routes>
      </main>
      <OrderPanel />
    </div>
  );
}

/** The homepage at `/` sits outside the app shell; everything else is the app. */
function Root() {
  const { pathname } = useLocation();
  const { listening } = useVoice();
  const home = pathname === '/';
  useEffect(() => {
    if (home) document.title = `${listening ? '● ' : ''}Brik Voice: run your store by talking`;
  }, [home, listening]);
  return (
    <>
      {home ? <Home /> : <Shell />}
      <HelpSheet />
    </>
  );
}

export function App() {
  return (
    <ToastProvider>
      <VoiceProvider>
        <Root />
      </VoiceProvider>
    </ToastProvider>
  );
}
