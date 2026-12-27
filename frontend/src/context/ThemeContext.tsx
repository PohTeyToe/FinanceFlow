import { storage, themeKey } from '../services/storageKeys';
import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { ThemeProvider as MuiThemeProvider, createTheme } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';

type ThemeMode = 'light' | 'dark';

interface ThemeContextType {
  mode: ThemeMode;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(() => {
    const saved = storage().getItem(themeKey) as ThemeMode;
    if (saved === 'dark' || saved === 'light') return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  useEffect(() => {
    storage().setItem(themeKey, mode);
  }, [mode]);

  const toggleTheme = () => {
    setMode((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const theme = useMemo(
    () =>
      createTheme({
        palette: {
          mode,
          primary: {
            main: mode === 'light' ? '#006458' : '#83e0ca',
            light: '#1d8576',
            dark: mode === 'light' ? '#014b44' : '#abeeda',
          },
          action: mode === 'dark' ? { disabled: '#cadde2', disabledBackground: '#345468' }
            : { disabled: '#496569', disabledBackground: '#d5e2dd' },
          secondary: {
            main: '#7c3aed',
            light: '#8b5cf6',
            dark: '#6d28d9',
          },
          success: {
            main: mode === 'light' ? '#006458' : '#83e0ca',
            light: '#34d399',
            dark: '#059669',
          },
          error: {
            main: mode === 'light' ? '#b43b20' : '#ffae91',
            light: '#f87171',
            dark: '#dc2626',
          },
          warning: {
            main: '#f59e0b',
            light: '#fbbf24',
            dark: '#d97706',
          },
          background: {
            default: mode === 'light' ? '#fffdf5' : '#102f43',
            paper: mode === 'light' ? '#fffef9' : '#14354a',
          },
          text: {
            primary: mode === 'light' ? '#102f43' : '#f1f5f9',
            secondary: mode === 'light' ? '#47626b' : '#b5cdd6',
          },
        },
        typography: {
          fontFamily: '"DM Sans", "Helvetica", "Arial", sans-serif',
          h1: {
            fontWeight: 700,
          },
          h2: {
            fontWeight: 700,
          },
          h3: {
            fontWeight: 600,
          },
          h4: {
            fontFamily: '"Fraunces", Georgia, serif',
            fontWeight: 600,
          },
          h5: {
            fontWeight: 600,
          },
          h6: {
            fontWeight: 600,
          },
        },
        shape: {
          borderRadius: 12,
        },
        components: {
          MuiButton: {
            styleOverrides: {
              root: {
                textTransform: 'none',
                fontWeight: 600,
                borderRadius: 32,
                minHeight: 44,
                boxShadow: 'none',
                padding: '10px 20px',
              },
            },
          },
          MuiCard: { styleOverrides: { root: {
            borderRadius: 16, boxShadow: 'none', border: '1px solid ' + (mode === 'light' ? '#c1d2ce' : '#456879'),
          } } },
          MuiDialog: { styleOverrides: { paper: {
            borderRadius: 22, overflowWrap: 'anywhere',
            '@media(max-width:600px)': { margin: 15, width: 'calc(100% - 30px)' },
          } } },
          MuiDialogTitle: { styleOverrides: { root: {
            font: '600 30px/1.1 Fraunces, Georgia, serif', letterSpacing: '-.035em', paddingTop: 28,
          } } },
          MuiDialogActions: { styleOverrides: { root: { borderTop: '1px dashed #7d969f', paddingTop: 16 } } },
          MuiOutlinedInput: { styleOverrides: { notchedOutline: { borderColor: mode === 'light' ? '#718f96' : '#8aabb8' } } },
          MuiMenuItem: { styleOverrides: { root: { whiteSpace: 'normal', overflowWrap: 'anywhere', minHeight: 44 } } },
          MuiTextField: {
            styleOverrides: {
              root: {
                '& .MuiOutlinedInput-root': {
                  borderRadius: 8,
                },
              },
            },
          },
          MuiPaper: {
            styleOverrides: {
              root: {
                backgroundImage: 'none',
              },
            },
          },
        },
      }),
    [mode]
  );

  return (
    <ThemeContext.Provider value={{ mode, toggleTheme }}>
      <MuiThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </MuiThemeProvider>
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}

export default ThemeContext;
