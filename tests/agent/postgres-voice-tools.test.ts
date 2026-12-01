import { describe, expect, it } from 'vitest';
import {
  POSTGRES_DELIVERY_VOICE_TOOLS,
  POSTGRES_DISTRIBUTOR_VOICE_TOOLS,
  POSTGRES_RETAILER_VOICE_TOOLS,
  POSTGRES_SALESMAN_VOICE_TOOLS,
} from '../../lib/agent/postgresTools';

describe('PostgreSQL voice role tools', () => {
  it('lets the retailer discover offers while keeping the tool out of other workspaces', () => {
    expect(POSTGRES_RETAILER_VOICE_TOOLS).toContain('list_schemes');
    expect(POSTGRES_DISTRIBUTOR_VOICE_TOOLS).not.toContain('list_schemes');
    expect(POSTGRES_SALESMAN_VOICE_TOOLS).not.toContain('list_schemes');
    expect(POSTGRES_DELIVERY_VOICE_TOOLS).not.toContain('list_schemes');
  });
});
