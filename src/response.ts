export function parseResponse(responseBody: string): Record<string, string> {
  const response: Record<string, string> = {};
  const regex = /(\w+)=([^=]*)(?:,|$)/g;
  let match;

  while ((match = regex.exec(responseBody)) !== null) {
    response[match[1]] = match[2];
  }

  if (!response.hasOwnProperty('ret')) {
    throw new Error("missing 'ret' field in response");
  }

  if (response['ret'] !== 'OK') {
    return {};
  }

  if (response.hasOwnProperty('name')) {
    response['name'] = decodeURIComponent(response['name']);
  }

  return response;
}
