import React from 'react';

// Decorative icon/emoji: hidden from assistive technology (the text next to it carries the meaning).
export default function Ic({ children }) {
  return <span aria-hidden="true">{children}</span>;
}
