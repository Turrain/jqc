---
layout: home

hero:
  name: JQC
  text: Signal-Based Reactivity for jQuery
  tagline: Keep jQuery. Add signals. No virtual DOM. No build step.
  actions:
    - theme: brand
      text: Get Started
      link: /guide/getting-started
    - theme: alt
      text: API Reference
      link: /api/reactivity

features:
  - icon: ⚡
    title: Faster Than Preact Signals
    details: Doubly-linked reactive graph with O(1) subscribe/unsubscribe. Wins 5/6 benchmarks vs Preact Signals.
  - icon: 📄
    title: HTML Stays in HTML
    details: No JSX. No template strings. Your HTML lives in .html files. Directives wire up reactivity declaratively.
  - icon: 🎯
    title: Surgical DOM Updates
    details: Signal changes → only the one effect that reads it re-runs → jQuery patches the exact node. No diffing.
  - icon: 🔒
    title: AST-Sandboxed Expressions
    details: Full JavaScript expressions in directives, validated by acorn AST. Blocks prototype chain attacks, XSS, and code injection.
  - icon: 🧩
    title: 3-Tier Component Model
    details: "Inline scopes (zero JS) → Named scopes (one function) → Full components (lifecycle, middleware, props). Pick what fits."
  - icon: 🎰
    title: Slots & Auto-Render
    details: Register default templates. Components auto-render when empty. Override any part with data-slot.
---
