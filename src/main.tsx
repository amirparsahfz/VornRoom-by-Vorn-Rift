import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initPerformance, startPerformanceCalibration} from './lib/performance.ts';

// Decide the rendering profile before the first React paint. The inline boot script in
// index.html already set a provisional value; this refines it with real feature probes.
initPerformance();

createRoot(document.getElementById('root')!).render(<App />);

// Optional, conservative calibration: can only downgrade, never upgrades, never blocks.
startPerformanceCalibration();
