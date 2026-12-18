import { createBrowserRouter, RouterProvider } from 'react-router';
import { AppShell } from '../ui/AppShell.tsx';
import { BillsScreen } from '../features/bills/BillsScreen.tsx';
import { HistoryScreen } from '../features/history/HistoryScreen.tsx';
import { FriendsScreen } from '../features/friends/FriendsScreen.tsx';
import { SettingsScreen } from '../features/settings/SettingsScreen.tsx';
import { NewBillScreen } from '../features/capture/NewBillScreen.tsx';
import { NotFoundScreen } from '../features/NotFoundScreen.tsx';

const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { index: true, element: <BillsScreen /> },
      { path: 'history', element: <HistoryScreen /> },
      { path: 'friends', element: <FriendsScreen /> },
      { path: 'settings', element: <SettingsScreen /> },
    ],
  },
  { path: 'new/scan', element: <NewBillScreen mode="scan" /> },
  { path: 'new/manual', element: <NewBillScreen mode="manual" /> },
  { path: '*', element: <NotFoundScreen /> },
]);

export function App() {
  return <RouterProvider router={router} />;
}
