import React from 'react';

interface VornLogoIconProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<VornLogoIconProps['size']>, string> = {
  xs: 'w-7 h-7',
  sm: 'w-9 h-9',
  md: 'w-11 h-11',
  lg: 'w-16 h-16',
  xl: 'w-24 h-24',
};

/**
 * Renders the VornRoom emblem using exact iPhone app icon proportions (1:1 aspect ratio, 22.37% corner radius).
 */
export const VornLogoIcon: React.FC<VornLogoIconProps> = ({ size = 'sm', className = '' }) => {
  return (
    <div
      className={`relative aspect-square shrink-0 overflow-hidden rounded-[22.37%] border border-[#F6DBC0]/50 shadow-[0_10px_26px_-8px_rgba(80,45,85,0.55),inset_0_1px_1px_rgba(248,244,233,0.5)] bg-[#502D55] ${SIZE_CLASSES[size]} ${className}`}
    >
      <picture className="block w-full h-full">
        <source srcSet="/assets/images/vorn-logo-256.webp" type="image/webp" />
        <img
          src="/assets/images/vorn-logo-256.png"
          width={256}
          height={256}
          alt="VornRoom"
          className="w-full h-full object-cover select-none"
          draggable={false}
          decoding="async"
        />
      </picture>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[22.37%] ring-1 ring-inset ring-white/20"
      />
    </div>
  );
};
