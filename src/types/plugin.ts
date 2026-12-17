export interface PluginFileRecord {
  path: string;
  name: string;
  dir: string;
  ext: string;
  lines: number;
  bytes: number;
  content: string;
}

export interface PluginFilesResponse {
  plugin: {
    name: string;
    slug: string;
    version: string;
    namespace: string;
    restNamespace: string;
    phpRequires: string;
    wpRequires: string;
    hposCompatible: boolean;
    sandboxNonce: string;
  };
  stats: {
    fileCount: number;
    totalLines: number;
    totalBytes: number;
  };
  files: PluginFileRecord[];
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface EndpointSpec {
  id: string;
  group: 'analytics' | 'products' | 'orders' | 'system';
  method: HttpMethod;
  path: string;
  title: string;
  description: string;
  defaultQuery?: string;
  defaultBody?: Record<string, unknown>;
}
