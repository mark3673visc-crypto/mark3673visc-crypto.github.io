(function () {
  "use strict";

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Footer year
  var year = document.getElementById("year");
  if (year) year.textContent = new Date().getFullYear();

  // Nav border on scroll
  var nav = document.querySelector(".nav");
  function onScroll() {
    if (nav) nav.classList.toggle("is-scrolled", window.scrollY > 8);
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // Highlight the nav link for the section in view
  var links = Array.prototype.slice.call(document.querySelectorAll(".nav__links a"));
  if ("IntersectionObserver" in window && links.length) {
    var byId = {};
    links.forEach(function (a) { byId[a.getAttribute("href").slice(1)] = a; });
    var navObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting && byId[entry.target.id]) {
          links.forEach(function (a) { a.classList.remove("is-active"); });
          byId[entry.target.id].classList.add("is-active");
        }
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    Object.keys(byId).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) navObserver.observe(el);
    });
  }

  // Reveal sections on scroll
  if (!reduceMotion && "IntersectionObserver" in window) {
    var targets = document.querySelectorAll(".section__head, .case, .principles, .timeline__item, .skills__group, .contact__inner");
    var revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });
    Array.prototype.forEach.call(targets, function (el) {
      el.classList.add("reveal");
      revealObserver.observe(el);
    });
  }

  // Animated workflow run log in the hero
  var card = document.querySelector(".runlog");
  var steps = card ? Array.prototype.slice.call(card.querySelectorAll("li")) : [];
  var status = document.getElementById("runlog-status");
  if (!card || !steps.length || reduceMotion) {
    if (status) status.textContent = "✓ completed";
    return;
  }

  card.classList.add("is-animated");
  var STEP_MS = 900;
  var HOLD_MS = 2800;

  function setStatus(text, warn) {
    if (!status) return;
    status.textContent = text;
    status.style.color = warn ? "var(--warn)" : "";
  }

  function run() {
    steps.forEach(function (li) { li.classList.remove("is-active", "is-done"); });
    setStatus("● running");
    var i = 0;
    function next() {
      if (i > 0) {
        steps[i - 1].classList.remove("is-active");
        steps[i - 1].classList.add("is-done");
      }
      if (i < steps.length) {
        steps[i].classList.add("is-active");
        if (steps[i].getAttribute("data-status") === "warn") setStatus("● awaiting review", true);
        else if (i > 0 && steps[i - 1].getAttribute("data-status") === "warn") setStatus("● running");
        i++;
        setTimeout(next, STEP_MS);
      } else {
        setStatus("✓ completed · audit logged");
        setTimeout(run, HOLD_MS);
      }
    }
    next();
  }
  run();
})();
