// Acceso del dueño: las páginas de gestión (presentaciones, editor,
// presentador, historial) exigen haber iniciado sesión con la cuenta
// registrada como dueña en la tabla mentiklon.owners.
// La página de votación (join.html) sigue siendo pública.
import { supa } from './supa.js';

const here = () => location.pathname.split('/').pop() + location.search;

export async function requireOwner() {
  const { data: { session } } = await supa.auth.getSession();
  if (!session) {
    location.replace(`login.html?next=${encodeURIComponent(here())}`);
    return new Promise(() => {}); // detiene la carga de la página
  }
  const { data: ok, error } = await supa.rpc('is_owner');
  if (error || !ok) {
    await supa.auth.signOut();
    location.replace('login.html?denied=1');
    return new Promise(() => {});
  }
  return session.user;
}

export async function signIn(email, password) {
  const { error } = await supa.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message === 'Invalid login credentials'
    ? 'Correo o contraseña incorrectos' : error.message);
  // El primer usuario que entra queda registrado como dueño (solo si aún no hay ninguno)
  const { data: ok, error: e2 } = await supa.rpc('claim_ownership');
  if (e2) throw new Error(e2.message);
  if (!ok) {
    await supa.auth.signOut();
    throw new Error('Esta cuenta no es la dueña de Mentiklon');
  }
}

export async function signOut() {
  await supa.auth.signOut();
  location.href = 'login.html';
}
