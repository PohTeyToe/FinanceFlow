import Entrance from '../components/Entrance';
import { useState } from 'react';
import { useNavigate, Link as RouterLink, useLocation } from 'react-router-dom';
import {
  TextField,
  Button,
  Typography,
  Link,
  Alert,
  InputAdornment,
  IconButton,
} from '@mui/material';
import {
  Visibility,
  VisibilityOff,
} from '@mui/icons-material';
import { useAuth } from '../hooks/useAuth';
import { describeError } from '../services/api';
import type { LoginRequest } from '../types';

const demo = import.meta.env.MODE === 'demo';

export default function Login() {
  const [formData, setFormData] = useState<LoginRequest>({
    email: demo ? 'maya.okafor@seed-v1.example' : '',
    password: demo ? 'password123' : '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: { pathname: string } })?.from?.pathname || '/dashboard';

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      await login(formData);
      navigate(from, { replace: true });
    } catch (err) {
      setError(describeError(err, "We couldn't sign you in. Please try again."));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Entrance title="Welcome Back">
      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}

      {demo && <p className="entry-note">Use made-up details only. All demo profiles use the same sample password, filled in below.</p>}
      <form onSubmit={handleSubmit} autoComplete={demo ? 'off' : 'on'}>
        <TextField
          fullWidth
          label="Email Address"
          name="email"
          type="email"
          value={formData.email}
          onChange={handleChange}
          required
          sx={{ mb: 2 }}
          autoComplete={demo ? 'off' : 'email'}
        />
        <TextField
          fullWidth
          label="Password"
          name="password"
          type={showPassword ? 'text' : 'password'}
          value={formData.password}
          onChange={handleChange}
          required
          sx={{ mb: 3 }}
          autoComplete="current-password"
          InputProps={{
            readOnly: demo,
            endAdornment: (
              <InputAdornment position="end">
                <IconButton aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword(!showPassword)}
                  edge="end"
                >
                  {showPassword ? <VisibilityOff /> : <Visibility />}
                </IconButton>
              </InputAdornment>
            ),
          }}
        />
        <Button
          type="submit"
          variant="contained"
          fullWidth
          size="large"
          disabled={isLoading}
          sx={{ mb: 2 }}
        >
          {isLoading ? 'Signing in...' : 'Sign In'}
        </Button>
      </form>

      <Typography variant="body2" textAlign="center" color="text.secondary">
        Don't have an account?{' '}
        <Link component={RouterLink} to="/register" fontWeight={600}>
          Sign Up
        </Link>
      </Typography>
    </Entrance>
  );
}
