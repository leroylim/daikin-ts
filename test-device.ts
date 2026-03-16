import { DaikinFactory } from './src/factory.js';

process.env.NODE_OPTIONS = '--openssl-legacy-provider';

async function main() {
  const IP = '[IP_REMOVED]';
  const KEY = '[KEY_REMOVED]';

  console.log(`Connecting to Daikin device at ${IP}...`);
  
  try {
    const device = await DaikinFactory(IP, { key: KEY });
    
    console.log(`\nDevice type: ${device.constructor.name}`);
    console.log(`MAC: ${device.mac}`);
    console.log(`Base URL: ${device.baseUrl}`);
    
    console.log('\n--- Current Status ---');
    console.log(`Power: ${device.values.get('pow')}`);
    console.log(`Mode: ${device.values.get('mode')}`);
    console.log(`Target Temp: ${device.targetTemperature}`);
    console.log(`Inside Temp: ${device.insideTemperature}`);
    console.log(`Outside Temp: ${device.outsideTemperature}`);
    console.log(`Fan Rate: ${device.values.get('f_rate')}`);
    console.log(`Fan Direction: ${device.values.get('f_dir')}`);
    
    console.log('\n--- All Values ---');
    device.showValues();
    
  } catch (error) {
    console.error('Error:', error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

main();
