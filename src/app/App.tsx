import { createBrowserRouter, Outlet, RouterProvider, ScrollRestoration } from 'react-router';
import { AppShell } from '../ui/AppShell.tsx';
import { BillsScreen } from '../features/bills/BillsScreen.tsx';
import { HistoryScreen } from '../features/history/HistoryScreen.tsx';
import { FriendsScreen } from '../features/friends/FriendsScreen.tsx';
import { SettingsScreen } from '../features/settings/SettingsScreen.tsx';
import { ScanScreen } from '../features/capture/ScanScreen.tsx';
import { ScanResultScreen } from '../features/bill/ScanResultScreen.tsx';
import { NotFoundScreen } from '../features/NotFoundScreen.tsx';
import { StartManualBill } from '../features/bill/StartManualBill.tsx';
import { LinesScreen } from '../features/bill/LinesScreen.tsx';
import { PeopleScreen } from '../features/bill/PeopleScreen.tsx';
import { AssignScreen } from '../features/bill/AssignScreen.tsx';
import { ResultsScreen } from '../features/bill/ResultsScreen.tsx';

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
      { path: 'new/scan', element: <ScanScreen /> },
      { path: 'new/manual', element: <StartManualBill /> },
      { path: 'bills/:billId/scan', element: <ScanResultScreen /> },
      { path: 'bills/:billId/lines', element: <LinesScreen /> },
      { path: 'bills/:billId/people', element: <PeopleScreen /> },
      { path: 'bills/:billId/assign', element: <AssignScreen /> },
      { path: 'bills/:billId', element: <ResultsScreen /> },
      { path: '*', element: <NotFoundScreen /> },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
