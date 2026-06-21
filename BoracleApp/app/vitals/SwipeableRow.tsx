// Stub - component not yet implemented
import React from 'react';
import { View } from 'react-native';

interface SwipeableRowProps {
  key?: string;
  point?: any;
  lang?: string;
  onDelete?: (point: any) => void;
  onEdit?: (point: any) => void;
  deletable?: boolean;
  editable?: boolean;
  children?: React.ReactNode;
}

export function SwipeableRow({ children, ...props }: SwipeableRowProps) {
  return <View {...props}>{children}</View>;
}

export default SwipeableRow;
