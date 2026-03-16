import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';
import type { AxiosError } from 'axios';
import { DaikinConnectionException } from './exceptions.js';

export interface RetryConfig {
  maxAttempts: number;
  retryDelay: number;
  retryCondition?: (error: AxiosError) => boolean;
}

const DEFAULT_RETRY_CONFIG: RetryConfig = {
  maxAttempts: 3,
  retryDelay: 200,
  retryCondition: (error: AxiosError) => {
    return (
      error.code === 'ECONNRESET' ||
      error.code === 'ETIMEDOUT' ||
      error.code === 'ECONNREFUSED' ||
      (error.response?.status ?? 0) >= 500
    );
  },
};

export class HttpClient {
  private client: AxiosInstance;
  private retryConfig: RetryConfig;

  constructor(baseURL: string, timeout = 30000, retryConfig?: Partial<RetryConfig>) {
    this.retryConfig = { ...DEFAULT_RETRY_CONFIG, ...retryConfig };
    this.client = axios.create({
      baseURL,
      timeout,
      validateStatus: () => true,
    });
  }

  setHeader(key: string, value: string): void {
    this.client.defaults.headers.common[key] = value;
  }

  removeHeader(key: string): void {
    delete this.client.defaults.headers.common[key];
  }

  async get<T = unknown>(url: string, config?: AxiosRequestConfig): Promise<T> {
    return this.executeWithRetry<T>(() => this.client.get<T>(url, config));
  }

  async post<T = unknown>(
    url: string,
    data?: unknown,
    config?: AxiosRequestConfig,
  ): Promise<T> {
    return this.executeWithRetry<T>(() =>
      this.client.post<T>(url, data, config),
    );
  }

  private async executeWithRetry<T>(
    requestFn: () => Promise<{ data: T }>,
    attempt = 1,
  ): Promise<T> {
    try {
      const response = await requestFn();
      return response.data;
    } catch (error) {
      const axiosError = error as AxiosError;

      if (
        attempt < this.retryConfig.maxAttempts &&
        this.retryConfig.retryCondition?.(axiosError)
      ) {
        await this.delay(this.retryConfig.retryDelay * attempt);
        return this.executeWithRetry(requestFn, attempt + 1);
      }

      if (axiosError.response?.status === 403) {
        throw new DaikinConnectionException(
          `HTTP 403 Forbidden for ${axiosError.config?.url}`,
        );
      }

      if (axiosError.response?.status === 404) {
        return {} as T;
      }

      throw new DaikinConnectionException(
        axiosError.message || 'Unknown error occurred',
      );
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

export function createHttpClient(
  baseURL: string,
  timeout?: number,
  retryConfig?: Partial<RetryConfig>,
): HttpClient {
  return new HttpClient(baseURL, timeout, retryConfig);
}
