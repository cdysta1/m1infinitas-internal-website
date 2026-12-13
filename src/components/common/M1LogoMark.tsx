import type { SVGProps } from 'react';

// M1 Infinitas brand mark (Threshold Aperture: circular resonance -> 45° Möbius cut -> architectural frame).
export function M1LogoMark({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 256 256"
      fill="currentColor"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path
        d="M118.10,158.41 L90.51,186.00 L78.00,186.00 A58.00,58.00 0 0 1 78.00,70.00 L90.51,70.00 L177.51,157.00 L201.00,157.00 L201.00,99.00 L177.51,99.00 L158.41,118.10 L137.90,97.59 L165.49,70.00 L230.00,70.00 L230.00,186.00 L165.49,186.00 L78.49,99.00 L78.00,99.00 A29.00,29.00 0 0 0 78.00,157.00 L78.49,157.00 L97.59,137.90 Z"
        fillRule="evenodd"
      />
    </svg>
  );
}
