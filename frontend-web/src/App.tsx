import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import ConciliacionSigepPage from './pages/ConciliacionSigepPage';

const queryClient = new QueryClient();

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/conciliacion-sigep" element={<ConciliacionSigepPage />} />
          <Route path="*" element={<div className="p-6">Ve a <a href="/conciliacion-sigep" className="text-blue-600">/conciliacion-sigep</a></div>} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}