import React from 'react';
import { TouchableOpacity, Text, StyleSheet, Alert, ActivityIndicator } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { router } from 'expo-router';

/**
 * Example Logout Button Component
 *
 * Usage:
 * <LogoutButton />
 *
 * Hoặc customize:
 * <LogoutButton title="Sign Out" onSuccess={() => toast('Goodbye!')} />
 */

interface LogoutButtonProps {
  title?: string;
  onSuccess?: () => void;
}

export function LogoutButton({ title = 'Logout', onSuccess }: LogoutButtonProps) {
  const { logout } = useAuth();
  const [isLoading, setIsLoading] = React.useState(false);

  const handleLogout = async () => {
    Alert.alert('Logout', 'Are you sure you want to logout?', [
      {
        text: 'Cancel',
        onPress: () => {},
        style: 'cancel',
      },
      {
        text: 'Logout',
        onPress: async () => {
          try {
            setIsLoading(true);
            await logout();
            onSuccess?.();
            // Redirect to sign in
            router.replace('/signin');
          } catch (error) {
            Alert.alert('Error', 'Failed to logout. Please try again.');
          } finally {
            setIsLoading(false);
          }
        },
        style: 'destructive',
      },
    ]);
  };

  if (isLoading) {
    return <ActivityIndicator />;
  }

  return (
    <TouchableOpacity style={styles.button} onPress={handleLogout} activeOpacity={0.7}>
      <Text style={styles.text}>{title}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    backgroundColor: '#ff4444',
    borderRadius: 8,
  },
  text: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
});
