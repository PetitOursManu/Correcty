/** Logo Correcty (décoratif : le nom est toujours écrit à côté). Source : src/assets/logo.png. */
import logo from "../assets/logo.png";

export function Logo({ taille = 36 }: { taille?: number }) {
  return <img src={logo} width={taille} height={taille} alt="" aria-hidden="true" className="shrink-0" />;
}
