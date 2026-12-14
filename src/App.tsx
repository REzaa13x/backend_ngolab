/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import Layout from './components/Layout';
import Login from './components/Login';
import CustomerDisplay from './components/CustomerDisplay';
import QueueBoard from './components/QueueBoard';
import ErrorBoundary from './components/ErrorBoundary';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { SettingsProvider } from './contexts/SettingsContext';

function AppContent() {
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  if (pathname === '/customer-display' || pathname.startsWith('/customer-display/')) {
    return <CustomerDisplay />;
  }
  if (pathname === '/queue-board' || pathname.startsWith('/queue-board/')) {
    return <QueueBoard />;
  }

  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="h-screen w-screen bg-slate-900 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Login />;
  }

  return <Layout />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <SettingsProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppContent />
          </BrowserRouter>
        </AuthProvider>
      </SettingsProvider>
    </ErrorBoundary>
  );
}

