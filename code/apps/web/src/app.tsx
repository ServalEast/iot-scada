import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/app-shell';
import { RequireAuth } from '@/components/require-auth';
import { AuthPage } from '@/pages/auth-page';
import { CanvasDetailPage } from '@/pages/canvas-detail-page';
import { CanvasesPage } from '@/pages/canvases-page';
import { DashboardDetailPage } from '@/pages/dashboard-detail-page';
import { DashboardsPage } from '@/pages/dashboards-page';
import { DeviceDetailPage } from '@/pages/device-detail-page';
import { GatewayDetailPage } from '@/pages/gateway-detail-page';
import { GatewaysPage } from '@/pages/gateways-page';
import { InvitationPage } from '@/pages/invitation-page';
import { MembersPage } from '@/pages/members-page';
import { ProfilePage } from '@/pages/profile-page';
import { WorkspaceSettingsPage } from '@/pages/workspace-settings-page';

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<AuthPage />} />
      <Route
        path="/invite/:token"
        element={
          <RequireAuth>
            <InvitationPage />
          </RequireAuth>
        }
      />
      <Route
        path="/canvases/:canvasId"
        element={
          <RequireAuth>
            <CanvasDetailPage />
          </RequireAuth>
        }
      />
      <Route
        path="/"
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route index element={<MembersPage />} />
        <Route path="gateways" element={<GatewaysPage />} />
        <Route path="gateways/:gatewayId" element={<GatewayDetailPage />} />
        <Route path="gateways/:gatewayId/devices/:deviceId" element={<DeviceDetailPage />} />
        <Route path="canvases" element={<CanvasesPage />} />
        <Route path="dashboards" element={<DashboardsPage />} />
        <Route path="dashboards/:dashboardId" element={<DashboardDetailPage />} />
        <Route path="settings" element={<WorkspaceSettingsPage />} />
        <Route path="profile" element={<ProfilePage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
