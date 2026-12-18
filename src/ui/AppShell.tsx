import { Outlet } from 'react-router';
import { TabBar } from './TabBar.tsx';

export function AppShell() {
  return (
    <>
      <Outlet />
      <TabBar />
    </>
  );
}
