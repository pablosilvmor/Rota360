import { ReactNode, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { DataProvider } from './contexts/DataContext';
import { PrivacyProvider } from './contexts/PrivacyContext';
import { Layout } from './components/Layout';
import { ConfirmModal } from './components/ConfirmModal';
import { Preloader } from './components/Preloader';

// Importações diretas para evitar problemas com code-splitting em produção
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Fleet } from './pages/Fleet';
import { Crlv } from './pages/Crlv';
import { Drivers } from './pages/Drivers';
import { Maintenance } from './pages/Maintenance';
import { Admin } from './pages/Admin';
import { Fuel } from './pages/Fuel';
import { Tracking } from './pages/Tracking';
import { Works } from './pages/Works';
import { Inspections } from './pages/Inspections';
import { Reports } from './pages/Reports';
import { Checklist } from './pages/Checklist';
import { AutoAlerta } from './pages/AutoAlerta';
import { AutoAlertaAdmin } from './pages/AutoAlertaAdmin';
import { VerifySignature } from './pages/VerifySignature';
import { Profile } from './pages/Profile';
import { Invoices } from './pages/Invoices';
import { AuditLogs } from './pages/AuditLogs';
import { ToastProvider } from './contexts/ToastContext';
import { ErrorBoundary } from './components/ErrorBoundary';

function ProtectedRoute({ children, path }: { children: ReactNode, path: string }) {
  const { user, userData, loading, logout } = useAuth();
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (userData && !userData.isActive) {
    return (
      <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-6 text-center">
        <span className="material-symbols-outlined text-[64px] text-error mb-4">analytics</span>
        <h1 className="text-2xl font-bold text-on-surface mb-2">Conta em Análise</h1>
        <p className="text-on-surface-variant font-medium mb-6">Sua conta encontra-se em análise ou bloqueada pelo administrador.<br/>Aguarde a liberação do acesso.</p>
        <button 
          onClick={() => setShowLogoutConfirm(true)} 
          className="px-6 py-2 bg-primary text-on-primary rounded-lg font-bold shadow-sm"
        >
          Sair
        </button>
        <ConfirmModal 
          isOpen={showLogoutConfirm}
          title="Sair do sistema?"
          message="Deseja realmente sair do sistema?"
          onConfirm={logout}
          onCancel={() => setShowLogoutConfirm(false)}
        />
      </div>
    );
  }
  if (path === '/audit' && userData?.role?.toLowerCase() !== 'admin' && !(userData?.allowedScreens || []).includes('/audit')) {
    return (
      <Layout>
        <div className="flex flex-col items-center justify-center h-full text-center">
          <span className="material-symbols-outlined text-[64px] text-error mb-4">gpp_maybe</span>
          <h2 className="text-xl font-bold text-on-surface mb-2">Acesso Restrito a Administrador</h2>
          <p className="text-on-surface-variant font-medium mb-6">Apenas administradores podem acessar a auditoria.</p>
        </div>
      </Layout>
    );
  }

  if (userData && path !== '/' && path !== '/profile' && !(userData.allowedScreens ?? []).includes(path) && userData.role?.toLowerCase() !== 'admin') {
    return (
      <Layout>
        <div className="flex flex-col items-center justify-center h-full text-center">
          <span className="material-symbols-outlined text-[64px] text-on-surface-variant mb-4">lock</span>
          <h2 className="text-xl font-bold text-on-surface mb-2">Acesso Negado</h2>
          <p className="text-on-surface-variant">Você não tem permissão para acessar esta tela.</p>
        </div>
      </Layout>
    );
  }
  return path === '/reports' ? <>{children}</> : <Layout>{children}</Layout>;
}

function PlaceholderPage({ title, description, icon }: { title: string, description: string, icon: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 px-4 text-center h-full animate-in fade-in duration-300">
      <span className="material-symbols-outlined text-[64px] text-primary mb-4">{icon}</span>
      <h2 className="text-3xl font-bold text-on-surface mb-2">{title}</h2>
      <p className="text-on-surface-variant font-medium max-w-md">{description}</p>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <DataProvider>
        <PrivacyProvider>
        <BrowserRouter>
          <ToastProvider>
            <ErrorBoundary>
              <Routes>
            <Route path="/checklist" element={<Checklist />} />
            <Route path="/autoalerta" element={<ProtectedRoute path="/autoalerta"><AutoAlerta /></ProtectedRoute>} />
            <Route path="/autoalerta-admin" element={<ProtectedRoute path="/autoalerta-admin"><AutoAlertaAdmin /></ProtectedRoute>} />
            <Route path="/verify/:id" element={<VerifySignature />} />
            <Route path="/login" element={<Login />} />
            <Route path="/" element={<ProtectedRoute path="/"><Dashboard /></ProtectedRoute>} />
            <Route path="/fleet" element={<ProtectedRoute path="/fleet"><Fleet /></ProtectedRoute>} />
            <Route path="/crlv" element={<ProtectedRoute path="/crlv"><Crlv /></ProtectedRoute>} />
            <Route path="/drivers" element={<ProtectedRoute path="/drivers"><Drivers /></ProtectedRoute>} />
            <Route path="/maintenance" element={<ProtectedRoute path="/maintenance"><Maintenance /></ProtectedRoute>} />
            <Route path="/inspections" element={<ProtectedRoute path="/inspections"><Inspections /></ProtectedRoute>} />
            <Route path="/inspections/:id" element={<ProtectedRoute path="/inspections"><Inspections /></ProtectedRoute>} />
            <Route path="/fuel" element={<ProtectedRoute path="/fuel"><Fuel /></ProtectedRoute>} />
            <Route path="/tracking" element={<ProtectedRoute path="/tracking"><Tracking /></ProtectedRoute>} />
            <Route path="/admin" element={<ProtectedRoute path="/admin"><Admin /></ProtectedRoute>} />
            <Route path="/profile" element={<ProtectedRoute path="/profile"><Profile /></ProtectedRoute>} />
            <Route path="/works" element={<ProtectedRoute path="/works"><Works /></ProtectedRoute>} />
            <Route path="/reports" element={<ProtectedRoute path="/reports"><Reports /></ProtectedRoute>} />
            <Route path="/invoices" element={<ProtectedRoute path="/invoices"><Invoices /></ProtectedRoute>} />
            <Route path="/audit" element={<ProtectedRoute path="/audit"><AuditLogs /></ProtectedRoute>} />
            
            <Route path="/suppliers" element={<ProtectedRoute path="/suppliers"><PlaceholderPage title="Fornecedores e Oficinas" description="Gestão de parceiros de manutenção e serviços externos." icon="build" /></ProtectedRoute>} />
            <Route path="/parts" element={<ProtectedRoute path="/parts"><PlaceholderPage title="Peças e Estoque" description="Controle de Insumos e peças de manutenção." icon="inventory" /></ProtectedRoute>} />
            <Route path="/fuel-stations" element={<ProtectedRoute path="/fuel-stations"><PlaceholderPage title="Postos de Combustível" description="Gestão de postos credenciados e relatórios de abastecimento." icon="local_gas_station" /></ProtectedRoute>} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ErrorBoundary>
        </ToastProvider>
      </BrowserRouter>
        </PrivacyProvider>
      </DataProvider>
    </AuthProvider>
);
}
