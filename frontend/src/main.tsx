import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './bank.css';

async function start() {
  if (import.meta.env.MODE === 'demo') {
    const { install } = await import('./demo/bank');
    await install();
  }

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

void start();
