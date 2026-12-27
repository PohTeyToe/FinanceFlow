import { storage, ownerKey } from '../../services/storageKeys';
import { useEffect } from 'react';
import Entrance from '../Entrance';
import { Alert, Button } from '@mui/material';
import { paymentLabel, readJournal } from '../../services/unansweredTransactions';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import LoadingSpinner from './LoadingSpinner';

interface ProtectedRouteProps {
  children: React.ReactNode;
}

export default function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { isAuthenticated, isLoading, sessionUnavailable } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <LoadingSpinner fullScreen message="Loading..." />;
  }

  if (sessionUnavailable) return <SignInUnavailable />;

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <>{children}</>;
}

// Keep the protected route in place. Show only the outstanding action for the
// saved session until /me confirms who is signed in.
function SignInUnavailable() {
  const { retrySession } = useAuth();
  const owner = storage().getItem(ownerKey);
  const pending = readJournal().open.find((entry) => entry.userId === owner);
  useEffect(() => {
    const retry = () => { if (!document.hidden) retrySession(); };
    window.addEventListener('online', retry);
    window.addEventListener('focus', retry);
    window.addEventListener('pageshow', retry);
    window.addEventListener('storage', retry);
    document.addEventListener('visibilitychange', retry);
    return () => {
      window.removeEventListener('online', retry);
      window.removeEventListener('focus', retry);
      window.removeEventListener('pageshow', retry);
      window.removeEventListener('storage', retry);
      document.removeEventListener('visibilitychange', retry);
    };
  }, [retrySession]);
  return (
    <Entrance title="Sign in">
      <Alert severity="warning">
        We can’t verify your sign-in right now.
        {pending && ` Your ${paymentLabel(pending)} is still unconfirmed. We’ll check when you reconnect.`}
      </Alert>
      <Button variant="contained" sx={{ mt: 2 }} onClick={retrySession}>Try again</Button>
    </Entrance>
  );
}
