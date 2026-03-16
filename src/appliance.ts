import * as net from 'net';
import { HttpClient } from './http.js';
import { ApplianceValues } from './values.js';
import { DaikinPowerMixin } from './power.js';
import { parseResponse } from './response.js';
import { getName } from './discovery.js';
import { DaikinException } from './exceptions.js';
import type { TranslationMap } from './types.js';

export class Appliance extends DaikinPowerMixin {
  static TRANSLATIONS: TranslationMap = {};
  static VALUES_TRANSLATION: Record<string, string> = {};
  static VALUES_SUMMARY: string[] = [];
  static INFO_RESOURCES: string[] = [];
  static MAX_CONCURRENT_REQUESTS = 4;

  public baseUrl: string;
  public deviceIp: string;
  public headers: Record<string, string> = {};
  protected httpClient: HttpClient;
  protected _energyConsumptionHistory = new Map<string, { datetime: Date; firstState: boolean; today: number | null; yesterday: number | null }[]>();
  protected _pendingRequests: Map<string, Promise<unknown>> = new Map();
  protected requestSemaphore: Promise<void>;

  public values: ApplianceValues = new ApplianceValues();

  constructor(deviceId: string) {
    super();
    this.deviceIp = this.discoverIp(deviceId);
    this.baseUrl = `http://${this.deviceIp}`;
    this.httpClient = new HttpClient(this.baseUrl);

    const semaphorePromise = new Promise<void>((resolve) => {
      this.requestSemaphore = Promise.resolve();
      resolve();
    });
    this.requestSemaphore = semaphorePromise as unknown as Promise<void>;
  }

  static daikinToHuman(dimension: string, value: string): string {
    const translations = this.TRANSLATIONS[dimension];
    if (translations) {
      return translations[value] || value;
    }
    return value;
  }

  static humanToDaikin(dimension: string, value: string): string {
    const translations = this.TRANSLATIONS[dimension];
    if (translations) {
      const reversed: Record<string, string> = {};
      for (const [k, v] of Object.entries(translations)) {
        reversed[v] = k;
      }
      return reversed[value] || value;
    }
    return value;
  }

  static daikinValues(dimension: string): string[] {
    const translations = this.TRANSLATIONS[dimension];
    if (translations) {
      return Object.values(translations).sort();
    }
    return [];
  }

  parseResponse(responseBody: string): Record<string, string> {
    return parseResponse(responseBody);
  }

  static translateMac(value: string): string {
    return value.match(/.{1,2}/g)?.join(':') || value;
  }

  discoverIp(deviceId: string): string {
    try {
      net.isIP(deviceId);
      return deviceId;
    } catch {
      // Continue to discovery
    }

    const deviceName = getName(deviceId);
    if (deviceName) {
      return deviceName.ip;
    }

    try {
      return net.lookup(deviceId) as string;
    } catch {
      throw new Error(`No device found for ${deviceId}`);
    }
  }

  async init(): Promise<void> {
    throw new Error('Not implemented');
  }

  async getResource(path: string, params?: Record<string, string>): Promise<Record<string, string>> {
    const cacheKey = path + JSON.stringify(params);

    if (this._pendingRequests.has(cacheKey)) {
      return this._pendingRequests.get(cacheKey) as Promise<Record<string, string>>;
    }

    const requestPromise = this.doGetResource(path, params);
    this._pendingRequests.set(cacheKey, requestPromise);

    try {
      return await requestPromise;
    } finally {
      this._pendingRequests.delete(cacheKey);
    }
  }

  private async doGetResource(
    path: string,
    params?: Record<string, string>,
  ): Promise<Record<string, string>> {
    const url = `${this.baseUrl}/${path}`;

    let filteredParams = params;
    if (params && 'pass' in params) {
      filteredParams = { ...params, pass: '****' };
    }

    try {
      const response = await this.httpClient.get<string>(url, {
        params: filteredParams,
        headers: this.headers,
      });

      if (typeof response === 'string') {
        return this.parseResponse(response);
      }

      return {};
    } catch (error) {
      if (error instanceof Error && error.message.includes('404')) {
        return {};
      }
      throw error;
    }
  }

  async updateStatus(resources?: string[]): Promise<void> {
    if (!resources) {
      resources = this.getInfoResources();
    }

    resources = resources.filter((resource) =>
      this.values.shouldResourceBeUpdated(resource),
    );

    const results = await Promise.all(
      resources.map(async (resource) => {
        const data = await this.getResource(resource);
        return { resource, data };
      }),
    );

    for (const { resource, data } of results) {
      this.values.updateByResource(resource, data);
    }

    this.registerEnergyConsumptionHistory();
  }

  getInfoResources(): string[] {
    return this.INFO_RESOURCES;
  }

  showValues(onlySummary = false): void {
    const keys = onlySummary
      ? this.VALUES_SUMMARY
      : Array.from(this.values.keys()).sort();

    for (const key of keys) {
      if (this.values.has(key)) {
        const [k, val] = this.represent(key);
        console.log(`${k.padStart(20)}: ${val}`);
      }
    }
  }

  represent(key: string): [string, string] {
    const k = this.VALUES_TRANSLATION[key] || key;
    let val = this.values.get(key) || '';

    if (key === 'mode' && this.values.get('pow') === '0') {
      val = 'off';
    } else if (key === 'mac') {
      val = Appliance.translateMac(val);
    } else {
      val = (this.constructor as typeof Appliance).daikinToHuman(key, val);
    }

    return [k, val];
  }

  protected parseNumber(dimension: string): number | null {
    const value = this.values.get(dimension);
    if (!value) return null;
    const parsed = parseFloat(value);
    return isNaN(parsed) ? null : parsed;
  }

  get mac(): string {
    return this.values.get('mac') || this.deviceIp;
  }

  get supportAwayMode(): boolean {
    return this.values.has('en_hol');
  }

  get supportFanRate(): boolean {
    return this.values.has('f_rate');
  }

  get supportSwingMode(): boolean {
    return this.values.has('f_dir');
  }

  get supportOutsideTemperature(): boolean {
    return this.values.has('otemp');
  }

  get supportHumidity(): boolean {
    return this.humidity !== null;
  }

  get supportAdvancedModes(): boolean {
    return this.values.has('adv');
  }

  get supportCompressorFrequency(): boolean {
    return this.values.has('cmpfreq');
  }

  get supportFilterDirty(): boolean {
    return (
      this.values.has('en_filter_sign') &&
      this.values.has('filter_sign_info') &&
      this.parseNumber('en_filter_sign') === 1
    );
  }

  get supportZoneCount(): boolean {
    return this.values.has('en_zone');
  }

  get supportEnergyConsumption(): boolean {
    return super.supportEnergyConsumption;
  }

  get outsideTemperature(): number | null {
    return this.parseNumber('otemp');
  }

  get insideTemperature(): number | null {
    return this.parseNumber('htemp');
  }

  get targetTemperature(): number | null {
    return this.parseNumber('stemp');
  }

  get compressorFrequency(): number | null {
    return this.parseNumber('cmpfreq');
  }

  get filterDirty(): number | null {
    return this.parseNumber('filter_sign_info');
  }

  get zoneCount(): number | null {
    return this.parseNumber('en_zone');
  }

  get humidity(): number | null {
    return this.parseNumber('hhum');
  }

  get targetHumidity(): number | null {
    return this.parseNumber('shum');
  }

  get currentTotalPowerConsumption(): number {
    return this.currentPowerConsumption('total', undefined, 0.5);
  }

  get lastHourCoolEnergyConsumption(): number {
    return this.currentPowerConsumption(
      'cool',
      60 * 60 * 1000,
      5 * 60 * 1000,
    );
  }

  get lastHourHeatEnergyConsumption(): number {
    return this.currentPowerConsumption(
      'heat',
      60 * 60 * 1000,
      5 * 60 * 1000,
    );
  }

  get fanRate(): string[] {
    const translations = (this.constructor as typeof Appliance).TRANSLATIONS['f_rate'];
    if (translations) {
      return Object.values(translations).map((v) => v.charAt(0).toUpperCase() + v.slice(1));
    }
    return [];
  }

  get swingModes(): string[] {
    const translations = (this.constructor as typeof Appliance).TRANSLATIONS['f_dir'];
    if (translations) {
      return Object.values(translations).map((v) => v.charAt(0).toUpperCase() + v.slice(1));
    }
    return [];
  }

  async set(_settings: Record<string, string>): Promise<void> {
    throw new Error('Not implemented');
  }

  async setHoliday(_mode: string): Promise<void> {
    throw new Error('Not implemented');
  }

  async setAdvancedMode(_mode: string, _value: string): Promise<void> {
    throw new Error('Not implemented');
  }

  async setStreamer(_mode: string): Promise<void> {
    throw new Error('Not implemented');
  }

  get zones(): undefined {
    return undefined;
  }

  async setZone(_zoneId: number, _key: string, _value: string): Promise<void> {
    throw new Error('Not implemented');
  }
}
