import * as dgram from 'dgram';
import * as os from 'os';
import { parseResponse } from './response.js';
import type { DiscoveryDevice } from './types.js';

const UDP_SRC_PORT = 30000;
const UDP_DST_PORT = 30050;
const RCV_BUFSIZ = 1024;
const GRACE_SECONDS = 1;
const DISCOVERY_MSG = 'DAIKIN_UDP/common/basic_info';

export class Discovery {
  private socket: dgram.Socket;
  private devices: Map<string, DiscoveryDevice> = new Map();

  constructor() {
    this.socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  }

  poll(stopIfFound?: string, targetIp?: string): DiscoveryDevice[] {
    return new Promise((resolve, reject) => {
      const broadcastIps = this.getBroadcastIps(targetIp);

      const timeout = setTimeout(() => {
        this.socket.close();
        resolve(Array.from(this.devices.values()));
      }, GRACE_SECONDS * 1000);

      this.socket.on('message', (msg, rinfo) => {
        try {
          const data = parseResponse(msg.toString('utf-8'));

          if (!data.mac) {
            throw new Error('No MAC found for device');
          }

          const device: DiscoveryDevice = {
            name: data.name || '',
            ip: rinfo.address,
            mac: data.mac,
            port: rinfo.port,
          };

          this.devices.set(data.mac, device);

          if (stopIfFound && data.name?.toLowerCase() === stopIfFound.toLowerCase()) {
            clearTimeout(timeout);
            this.socket.close();
            resolve(Array.from(this.devices.values()));
          }
        } catch {
          // Invalid message, ignore
        }
      });

      this.socket.on('error', (err) => {
        clearTimeout(timeout);
        this.socket.close();
        reject(err);
      });

      this.socket.bind(UDP_SRC_PORT, () => {
        this.socket.setBroadcast(true);

        for (const ip of broadcastIps) {
          const message = Buffer.from(DISCOVERY_MSG, 'utf-8');
          this.socket.send(message, 0, message.length, UDP_DST_PORT, ip);
        }
      });
    }) as unknown as DiscoveryDevice[];
  }

  private getBroadcastIps(targetIp?: string): string[] {
    if (targetIp) {
      return [targetIp];
    }

    const interfaces = os.networkInterfaces();
    const broadcastIps: string[] = [];

    for (const name in interfaces) {
      const iface = interfaces[name];
      if (!iface) continue;

      for (const info of iface) {
        if (info.family === 'IPv4' && info.broadcast) {
          broadcastIps.push(info.broadcast);
        }
      }
    }

    return broadcastIps;
  }
}

export function getDevices(): DiscoveryDevice[] {
  const discovery = new Discovery();
  return discovery.poll() as unknown as DiscoveryDevice[];
}

export function getName(name: string): DiscoveryDevice | null {
  const discovery = new Discovery();
  const devices = discovery.poll(name) as unknown as DiscoveryDevice[];

  for (const device of devices) {
    if (device.name.toLowerCase() === name.toLowerCase()) {
      return device;
    }
  }

  return null;
}
