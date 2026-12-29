import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/**
 * Runs `open` once when a link sent this page an instruction, e.g. <Link to="/projects" state={{ create: true }}>.
 * The instruction is then removed, so refreshing the page does not open the form again.
 */
export function useOpenOnArrival(key, open) {
  const { state } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (!state?.[key]) return;
    open(state[key]);
    navigate('.', { replace: true, state: null });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
