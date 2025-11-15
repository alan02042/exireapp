// tests/mocks/lucide-react.js
const React = require('react');

// This is a proxy that will intercept any named import from 'lucide-react'
// and return a simple dummy component.
module.exports = new Proxy({}, {
  get: (target, name) => {
    if (name === '__esModule') {
      return false;
    }
    // Return a mock React component
    const MockIcon = React.forwardRef((props, ref) => {
      // Use a span and data attribute for easy testing
      return React.createElement('span', { ...props, ref, 'data-lucide-icon': name });
    });
    MockIcon.displayName = `MockLucideIcon(${name})`;
    return MockIcon;
  },
});
