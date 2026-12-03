import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import './styles/tokens.css';
import './styles.css';
import './styles/app.css';
import './styles/motion.css';
import { installExitAnimations } from './ui/motion.js';
import { installTouchHelpers } from './ui/touch.js';
import './styles/calendar.css';
import './styles/tablero.css';
import './styles/parte.css';
import './styles/etapas-grid.css';
import './styles/tablet.css';

installExitAnimations();
installTouchHelpers();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
