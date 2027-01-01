import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Types } from 'mongoose';
import { SetupDirection } from '@atp/types';
import { OrdersService } from './orders.service';

describe('OrdersService (Gated Phase 4)', () => {
  const mockOrderModel = { findOne: jest.fn(), create: jest.fn() };
  const mockBrokersService = { getOwnedConnection: jest.fn().mockResolvedValue({ _id: new Types.ObjectId() }) };
  const mockAuditService = { record: jest.fn() };

  it('rejects order submission without explicitConfirmation', async () => {
    const config = { get: jest.fn((_k: string, def: string) => def) } as unknown as ConfigService;
    const service = new OrdersService(mockOrderModel as never, mockBrokersService as never, config, mockAuditService as never);

    await expect(
      service.submit(new Types.ObjectId().toString(), {
        connectionId: new Types.ObjectId().toString(),
        symbol: 'RELIANCE',
        side: SetupDirection.BUY,
        quantity: 1,
        orderType: 'MARKET',
        explicitConfirmation: false,
        idempotencyKey: 'key-123456',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks live order execution when BROKER_EXECUTION_ENABLED is false', async () => {
    const config = { get: jest.fn(() => 'false') } as unknown as ConfigService;
    const service = new OrdersService(mockOrderModel as never, mockBrokersService as never, config, mockAuditService as never);

    await expect(
      service.submit(new Types.ObjectId().toString(), {
        connectionId: new Types.ObjectId().toString(),
        symbol: 'RELIANCE',
        side: SetupDirection.BUY,
        quantity: 1,
        orderType: 'MARKET',
        explicitConfirmation: true,
        idempotencyKey: 'key-123456',
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(mockOrderModel.create).not.toHaveBeenCalled();
  });

  it("blocks an order the user's own limits refuse, even with execution enabled", async () => {
    const config = { get: jest.fn(() => 'true') } as unknown as ConfigService;
    const safety = { refusals: jest.fn().mockResolvedValue({ estimatedValue: 13000, reasons: ['Your kill switch is on'] }) };
    const service = new OrdersService(mockOrderModel as never, mockBrokersService as never, config, mockAuditService as never, undefined, safety as never);
    mockOrderModel.findOne.mockResolvedValue(null);

    await expect(
      service.submit(new Types.ObjectId().toString(), {
        connectionId: new Types.ObjectId().toString(),
        symbol: 'RELIANCE',
        side: SetupDirection.BUY,
        quantity: 10,
        orderType: 'LIMIT',
        price: 1300,
        explicitConfirmation: true,
        idempotencyKey: 'key-654321',
      }),
    ).rejects.toThrow('Your kill switch is on');
    expect(mockOrderModel.create).not.toHaveBeenCalled();
  });

  it('previews order without submitting even when execution is disabled', async () => {
    const config = { get: jest.fn(() => 'false') } as unknown as ConfigService;
    const service = new OrdersService(mockOrderModel as never, mockBrokersService as never, config, mockAuditService as never);

    const preview = await service.preview(new Types.ObjectId().toString(), {
      connectionId: new Types.ObjectId().toString(),
      symbol: 'RELIANCE',
      side: SetupDirection.BUY,
      quantity: 2,
      orderType: 'LIMIT',
      price: 1300,
    });

    expect(preview.estimatedValue).toBe(2600);
    expect(preview.brokerExecutionEnabled).toBe(false);
    expect(preview.warnings.length).toBeGreaterThan(0);
    expect(mockOrderModel.create).not.toHaveBeenCalled();
  });
});
