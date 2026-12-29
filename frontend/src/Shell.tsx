import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import GlassNavbar from "./GlassNavbar";

export default function Shell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (location.hash) {
        const target = document.getElementById(location.hash.slice(1));
        target?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: "start" });
      } else window.scrollTo({ top: 0, behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [location.key, location.hash]);
  return <div className="app-shell"><a className="skip-link" href="#main-content" onClick={(event) => {
    event.preventDefault();
    document.getElementById("main-content")?.focus();
  }}>Skip to content</a><GlassNavbar /><main id="main-content" tabIndex={-1} className="app-main">{children}</main><footer className="app-footer"><span>InterviewOS</span><button type="button" onClick={() => {
    document.getElementById("main-content")?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }}>Back to top</button></footer></div>;
}
