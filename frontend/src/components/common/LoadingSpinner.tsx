import DemoLabel from '../DemoLabel';
import { Box, CircularProgress, Typography, useTheme } from '@mui/material';

interface LoadingSpinnerProps {
  message?: string;
  fullScreen?: boolean;
}

export default function LoadingSpinner({ message, fullScreen = false }: LoadingSpinnerProps) {
  const mode = useTheme().palette.mode;
  return (
    <Box role="status" className={fullScreen ? 'bank ' + mode : undefined}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        ...(fullScreen && {
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          bgcolor: 'background.default',
          zIndex: 9999,
        }),
        ...(!fullScreen && {
          py: 8,
        }),
      }}
    >
      {fullScreen && <img width="56" src={import.meta.env.BASE_URL + 'mark.svg'} alt="" />}
      <CircularProgress size={30} />
      {message && (
        <Typography variant="body2" color="text.secondary">
          {message}
        </Typography>
      )}
      {fullScreen && <DemoLabel />}
    </Box>
  );
}
