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

export const VornLogoIcon: React.FC<VornLogoIconProps> = ({ size = 'sm', className = '' }) => (
  <img src="/portal.svg" width="44" height="44" alt="" draggable={false}
    className={`shrink-0 select-none ${SIZE_CLASSES[size]} ${className}`} />
);
