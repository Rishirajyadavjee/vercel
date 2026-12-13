import React, { useState, useEffect } from 'react';
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Menu, X } from 'lucide-react';

export default function Navbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 40);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname, location.hash]);

  const scrollToSection = (sectionId) => {
    setMobileMenuOpen(false);
    if (location.pathname !== '/') {
      navigate('/', { state: { targetId: sectionId } });
    } else {
      const el = document.getElementById(sectionId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
      }
    }
  };

  return (
    <header className={`navbar navbar-expand-lg navbar-dark ${scrolled ? 'scrolled' : ''}`}>
      <div className="container-fluid nav-container">
        <Link
          to="/"
          className="logo navbar-brand m-0"
          onClick={() => {
            setMobileMenuOpen(false);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        >
          <span className="logo-dot"></span>
          Portfolio
        </Link>

        <button
          type="button"
          className="navbar-toggler custom-toggler d-lg-none"
          aria-controls="mainNavbarCollapse"
          aria-expanded={mobileMenuOpen}
          aria-label="Toggle navigation"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
        >
          {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>

        <div
          id="mainNavbarCollapse"
          className={`collapse navbar-collapse ${mobileMenuOpen ? 'show' : ''}`}
        >
          <nav className="nav-links navbar-nav mx-lg-auto align-items-lg-center">
            <NavLink
              to="/"
              className={({ isActive }) =>
                isActive && location.hash === '' ? 'nav-link active' : 'nav-link'
              }
              onClick={() => {
                setMobileMenuOpen(false);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              Home
            </NavLink>
            <a
              href="#about"
              className="nav-link"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('about');
              }}
            >
              About
            </a>
            <NavLink
              to="/projects"
              className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
              onClick={() => setMobileMenuOpen(false)}
            >
              Projects
            </NavLink>
          </nav>

          <div className="nav-cta-wrap mt-3 mt-lg-0">
            <a
              href="#contact"
              className="btn-pill btn-pill-white w-100 w-lg-auto justify-content-center"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('contact');
              }}
            >
              <span>Get in touch</span>
              <div className="btn-icon btn-icon-orange">
                <ArrowRight size={14} strokeWidth={2.5} />
              </div>
            </a>
          </div>
        </div>
      </div>
    </header>
  );
}
