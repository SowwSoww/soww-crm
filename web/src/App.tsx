import { Navigate, Route, Routes } from 'react-router-dom';
import { useSession } from './session';
import Layout from './components/Layout';
import Login from './pages/Login';
import Invite from './pages/Invite';
import Users from './pages/Users';
import Account from './pages/Account';
import Placeholder from './pages/Placeholder';
import Connections from './pages/Connections';
import Orders from './pages/Orders';
import Products from './pages/Products';
import Summary from './pages/Summary';
import PlanFact from './pages/PlanFact';
import Stocks from './pages/Stocks';
import Promo from './pages/Promo';
import Payments from './pages/Payments';
import Finance from './pages/Finance';
import Bank from './pages/Bank';
import Dynamics from './pages/Dynamics';
import Funnel from './pages/Funnel';
import Sheets from './pages/Sheets';
import Cards from './pages/Cards';
import Unit from './pages/Unit';
import SelfBuyPage from './pages/SelfBuy';
import Kiz from './pages/Kiz';
import Goals from './pages/Goals';
import CallReport from './pages/CallReport';
import { SELF_ON } from './reports';

// Разделы, которые появятся на следующих этапах
const STAGE: Record<string, string> = {};

export default function App() {
  const { me, meta, loading, level } = useSession();
  if (loading) return <div className="center">Загрузка…</div>;

  return (
    <Routes>
      <Route path="/invite/:token" element={<Invite />} />
      {!me ? (
        <Route path="*" element={<Login />} />
      ) : (
        <Route element={<Layout />}>
          <Route path="/users" element={level('users') !== 'none' ? <Users /> : <Navigate to="/" replace />} />
          <Route path="/account" element={<Account />} />
          {meta?.modules.filter(m => m.id !== 'users' && (SELF_ON || m.id !== 'self')).map(m => (
            <Route key={m.id} path={`/${m.id}`}
              element={level(m.id) === 'none' ? <Navigate to="/" replace />
                : m.id === 'api' ? <Connections /> : m.id === 'orders' ? <Orders /> : m.id === 'ref' ? <Products /> : m.id === 'sum' ? <Summary /> : m.id === 'plan' ? <PlanFact /> : m.id === 'stock' ? <Stocks /> : m.id === 'promo' ? <Promo /> : m.id === 'pay' ? <Payments /> : m.id === 'fin' ? <Finance /> : m.id === 'bank' ? <Bank /> : m.id === 'dyn' ? <Dynamics /> : m.id === 'funnel' ? <Funnel /> : m.id === 'sheets' ? <Sheets /> : m.id === 'cards' ? <Cards /> : m.id === 'unit' ? <Unit /> : m.id === 'self' ? <SelfBuyPage /> : m.id === 'call' ? <CallReport /> : m.id === 'kiz' ? <Kiz /> : m.id === 'goals' ? <Goals />
                : <Placeholder title={m.name} stage={STAGE[m.id]} />} />
          ))}
          <Route path="*" element={<Home />} />
        </Route>
      )}
    </Routes>
  );
}

function Home() {
  const { meta, level } = useSession();
  const first = meta?.modules.find(m => level(m.id) !== 'none');
  if (!first) return <div className="card"><h3>Пока нет доступа ни к одному разделу</h3><p className="mut">Попроси владельца открыть нужные разделы.</p></div>;
  return <Navigate to={`/${first.id}`} replace />;
}
