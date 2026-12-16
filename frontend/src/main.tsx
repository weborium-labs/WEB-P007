import ReactDOM from 'react-dom/client';
import App from './App';
import { AuthInitializer } from './component/AuthInitializer';
import { ThemeInitializer } from './component/ThemeInitializer';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <AuthInitializer>
    <ThemeInitializer>
      <App />
    </ThemeInitializer>
  </AuthInitializer>,
);
