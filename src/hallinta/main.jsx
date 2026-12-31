import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './hallinta.css';
import HallintaApp from './HallintaApp.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <HallintaApp />
  </StrictMode>
);
