"use strict";

document.querySelectorAll("#copyright-year").forEach((element) => {
  element.textContent = String(new Date().getFullYear());
});

const menuToggle = document.querySelector(".menu-toggle");
const navLinks = document.querySelector(".nav-links");
if (menuToggle && navLinks) {
  menuToggle.addEventListener("click", () => {
    const expanded = menuToggle.getAttribute("aria-expanded") === "true";
    menuToggle.setAttribute("aria-expanded", String(!expanded));
    menuToggle.setAttribute("aria-label", expanded ? "Open menu" : "Close menu");
    navLinks.classList.toggle("is-open", !expanded);
  });
}
