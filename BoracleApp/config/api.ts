import { getServerUrl } from '../shared/config/ServerConfigStore';

export function getApiBaseUrl(): string {
  return getServerUrl();
}