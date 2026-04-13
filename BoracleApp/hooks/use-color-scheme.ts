import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';

export function useColorScheme() {
	const { resolvedColorScheme } = useAppPreferences();
	return resolvedColorScheme;
}
