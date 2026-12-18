import { createBrowserRouter, Outlet, RouterProvider, ScrollRestoration } from 'react-router';
import { AppShell } from '../ui/AppShell.tsx';
import { BillsScreen } from '../features/bills/BillsScreen.tsx';
import { HistoryScreen } from '../features/history/HistoryScreen.tsx';
import { FriendsScreen } from '../features/friends/FriendsScreen.tsx';
import { SettingsScreen } from '../features/settings/SettingsScreen.tsx';
import { NotFoundScreen } from '../features/NotFoundScreen.tsx';
import { StartManualBill } from '../features/bill/StartManualBill.tsx';
import { LinesScreen } from '../features/bill/LinesScreen.tsx';
import { PeopleScreen } from '../features/bill/PeopleScreen.tsx';
import { AssignScreen } from '../features/bill/AssignScreen.tsx';

// Screens with heavy code (the bill reader, QR codes) load when first opened, and are
// precached for offline use like everything else.
const scanScreen = async () => ({
  Component: (await import('../features/capture/ScanScreen.tsx')).ScanScreen,
});
const scanResultScreen = async () => ({
  Component: (await import('../features/bill/ScanResultScreen.tsx')).ScanResultScreen,
});
const resultsScreen = async () => ({
  Component: (await import('../features/bill/ResultsScreen.tsx')).ResultsScreen,
});

/** Every screen opens at the top; going back restores where you were. */
function Root() {
  return (
    <>
      <Outlet />
      <ScrollRestoration />
    </>
  );
}

const router = createBrowserRouter([
  {
    element: <Root />,
    children: [
      {
        element: <AppShell />,
        children: [
          { index: true, element: <BillsScreen /> },
          { path: 'history', element: <HistoryScreen /> },
          { path: 'friends', element: <FriendsScreen /> },
          { path: 'settings', element: <SettingsScreen /> },
        ],
      },
      { path: 'new/scan', lazy: scanScreen },
      { path: 'new/manual', element: <StartManualBill /> },
      { path: 'bills/:billId/scan', lazy: scanResultScreen },
      { path: 'bills/:billId/lines', element: <LinesScreen /> },
      { path: 'bills/:billId/people', element: <PeopleScreen /> },
      { path: 'bills/:billId/assign', element: <AssignScreen /> },
      { path: 'bills/:billId', lazy: resultsScreen },
      { path: '*', element: <NotFoundScreen /> },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
