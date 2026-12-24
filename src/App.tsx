import { lazy, Suspense, useEffect, useRef } from "react";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BrowserRouter, Routes, Route, Outlet, useLocation } from "react-router-dom";
import { ThemeProvider } from "@/components/theme-provider";
import { AuthProvider, RequireAuth } from "@/lib/auth";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import Home from "@/pages/Home";
import { CommandPalette } from "@/components/CommandPalette";
import { ScrollProgress } from "@/components/Fx";
import { CursorFx, PauseOffscreen, RouteCurtain, SmoothScroll } from "@/components/Transitions";
import { AskOmnia } from "@/components/AskOmnia";

// Each page is its own download. They are fetched quietly once the first page is idle, so navigation stays instant.
const pages = {
  About: () => import("@/pages/About"),
  Contact: () => import("@/pages/Contact"),
  Login: () => import("@/pages/Login"),
  Dashboard: () => import("@/pages/Dashboard"),
  Tools: () => import("@/pages/Tools"),
  Legal: () => import("@/pages/Legal"),
  NotFound: () => import("@/pages/NotFound"),
};
const About = lazy(pages.About);
const Contact = lazy(pages.Contact);
const Login = lazy(pages.Login);
const Dashboard = lazy(pages.Dashboard);
const Tools = lazy(pages.Tools);
const Legal = lazy(pages.Legal);
const NotFound = lazy(pages.NotFound);
const warm = () => Object.values(pages).forEach((load) => load().catch(() => {}));
addEventListener("load", () => setTimeout(() => ("requestIdleCallback" in window ? requestIdleCallback(warm) : warm()), 2500));

const titles: Record<string, string> = {
  "/": "OMNIA — One Platform. Complete Protection.",
  "/tools": "Free security tools — OMNIA",
  "/about": "About — OMNIA",
  "/contact": "Contact — OMNIA",
  "/legal": "Legal — OMNIA",
  "/login": "Sign in — OMNIA",
  "/dashboard": "Dashboard — OMNIA",
};

// Scroll to #hash targets (e.g. /#pricing) or to top on every navigation.
function ScrollManager() {
  const { pathname, hash, key } = useLocation();
  const prev = useRef(pathname);
  useEffect(() => {
    const changedPage = prev.current !== pathname;
    prev.current = pathname;
    document.title = titles[pathname] ?? "Page not found — OMNIA";
    if (hash) {
      let tries = 0;
      let t: ReturnType<typeof setTimeout>;
      const go = () => {
        const el = document.getElementById(hash.slice(1));
        if (!el) {
          if (tries++ < 40) t = setTimeout(go, 100); // the page may still be downloading
          return;
        }
        if (window.__lenis) window.__lenis.scrollTo(el, { offset: -(parseFloat(getComputedStyle(el).scrollMarginTop) || 24) });
        else el.scrollIntoView({ behavior: "smooth" });
      };
      t = setTimeout(go, changedPage ? 500 : 0); // on a new page, wait for the route curtain
      return () => clearTimeout(t);
    }
    window.__lenis?.scrollTo(0, { immediate: true });
    window.scrollTo(0, 0);
    // `key` changes on every click, so choosing "Pricing" twice scrolls there twice
  }, [pathname, hash, key]);
  return null;
}

const Shell = ({ footer = true }: { footer?: boolean }) => (
  <div className="min-h-screen flex flex-col">
    <Header />
    {/* marketing pages slide under the floating header; keyed so each route fades in */}
    <main key={useLocation().pathname} className={`page-in flex-1 ${footer ? "-mt-[68px]" : ""}`}>
      <Suspense fallback={<div className="min-h-screen" />}>
        <Outlet />
        <PauseOffscreen />
      </Suspense>
    </main>
    {footer && <Footer />}
  </div>
);

const App = () => (
  <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
    <AuthProvider>
      <TooltipProvider>
        <Sonner position="top-center" />
        <BrowserRouter>
          <ScrollManager />
          <ScrollProgress />
          <RouteCurtain />
          <CursorFx />
          <SmoothScroll />
          <AskOmnia />
          <CommandPalette />
          <Routes>
            <Route path="/login" element={<Suspense fallback={<div className="min-h-screen" />}><Login /></Suspense>} />
            <Route element={<Shell footer={false} />}>
              <Route path="/dashboard" element={<RequireAuth><Dashboard /></RequireAuth>} />
            </Route>
            <Route element={<Shell />}>
              <Route path="/" element={<Home />} />
              <Route path="/tools" element={<Tools />} />
              <Route path="/about" element={<About />} />
              <Route path="/contact" element={<Contact />} />
              <Route path="/legal" element={<Legal />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </TooltipProvider>
    </AuthProvider>
  </ThemeProvider>
);

export default App;
