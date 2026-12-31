import React, { useId } from 'react';

// Marca MetOn: M desenhado dentro de um hexágono, na mesma linguagem do
// símbolo usado nas propostas. O traço esquerdo do M é claro e o direito
// usa o verde de destaque; o vértice central desce como um "check",
// legível mesmo recolhido, só com o ícone. Decorativo: quem nomeia a
// marca é o texto ao lado (ou o aria-label do bloco da marca).
export default function BrandMark({ className = '' }) {
  const gradientId = useId().replace(/:/g, '');
  return (
    <span className={'brand-mark ' + className} aria-hidden="true">
      <svg viewBox="0 0 48 48" role="presentation" focusable="false">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#173a29" />
            <stop offset="1" stopColor="#147a4d" />
          </linearGradient>
        </defs>
        <path
          className="brand-mark-hex"
          d="M24 2.5 42.5 13.25v21.5L24 45.5 5.5 34.75v-21.5Z"
          fill={`url(#${gradientId})`}
        />
        <path
          className="brand-mark-m-left"
          d="M15.5 33.5v-18L24 25.5"
          fill="none"
          stroke="#f2f8f3"
          strokeWidth="4.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          className="brand-mark-m-right"
          d="M24 25.5l8.5-10v18"
          fill="none"
          stroke="#3fd68a"
          strokeWidth="4.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
