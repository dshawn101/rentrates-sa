import {AuthRedirectErrors} from './components/auth/AuthRedirectErrors';
import { BrowserRouter } from 'react-router-dom';
import { RouteScroll } from './components/navigation/RouteScroll';
import { AuthProvider } from './hooks/useAuth';
import { ToastContainer } from './components/ui/ToastContainer';

import { CookieNotice } from './components/legal/CookieNotice';
import './styles/legal.css';
import { AppRoutes } from './AppRoutes';

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <RouteScroll />
        <AuthRedirectErrors />
        <AppRoutes />
        <CookieNotice />
        <ToastContainer />
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
