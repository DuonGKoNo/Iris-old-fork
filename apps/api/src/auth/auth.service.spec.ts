jest.mock('@nestjs/common', () => {
  class ConflictException extends Error {}
  class UnauthorizedException extends Error {}
  return {
    ConflictException,
    UnauthorizedException,
    Injectable: () => () => {},
    Inject: () => () => {},
  };
});

jest.mock('@nestjs/jwt', () => ({
  JwtService: class {
    async signAsync() {
      return 'mock.jwt.token';
    }
    async verifyAsync() {
      return { sub: 'u-1', sid: 'sess-1' };
    }
  },
}));

import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AuthService } from './auth.service';
import { hashPassword } from './password';
import { Config } from '../config';

function createMockDb() {
  const query = jest.fn();
  const tx = { query: jest.fn() } as unknown as EntityManager;
  const transaction = jest.fn(async (cb: (manager: EntityManager) => Promise<unknown>) => cb(tx));
  const db = { query, transaction, manager: { query } } as unknown as DataSource;
  return { db, query, txQuery: tx.query as jest.Mock, transaction };
}

const mockConfig: Config = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://postgres:postgres@localhost:5432/iris_test',
  JWT_SECRET: 'test-jwt-secret-key-with-at-least-48-characters-1234',
  WEB_ORIGIN: 'http://localhost:3000',
  PORT: 4000,
};

describe('AuthService (BUS Unit Tests with Mocked DAL/DataSource)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('[Normal] register tạo user, gán role STUDENT và phát hành token trong transaction mà không chạm DB thật', async () => {
    // Arrange
    const { db, txQuery, transaction } = createMockDb();
    const service = new AuthService(db, mockConfig);
    txQuery
      .mockResolvedValueOnce([]) // INSERT users
      .mockResolvedValueOnce([]) // INSERT user_roles
      .mockResolvedValueOnce([]) // INSERT sessions
      .mockResolvedValueOnce([]) // INSERT refresh_tokens
      .mockResolvedValueOnce([{ id: 'u-1', email: 'student@iris.test', display_name: 'Học viên A' }])
      .mockResolvedValueOnce([{ role: 'STUDENT' }]);

    // Act
    const result = await service.register({
      email: 'student@iris.test',
      password: 'StrongPassword123!',
      display_name: 'Học viên A',
      client_type: 'mobile',
    });

    // Assert
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(txQuery).toHaveBeenCalledTimes(6);
    expect(result.expires_in).toBe(900);
    expect(result.access_token).toEqual(expect.any(String));
    expect(result.refresh_token).toMatch(/^[a-f0-9]{64}$/);
    expect(result.user.roles).toEqual(['STUDENT']);
  });

  it('[Abnormal] register ném ConflictException (409) khi PostgreSQL báo trùng email (code 23505)', async () => {
    // Arrange
    const { db, txQuery } = createMockDb();
    const service = new AuthService(db, mockConfig);
    txQuery.mockRejectedValueOnce({ code: '23505' });

    // Act & Assert
    await expect(
      service.register({
        email: 'dup@iris.test',
        password: 'StrongPassword123!',
        display_name: 'Trùng Email',
        client_type: 'web',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('[Abnormal] login từ chối bằng UnauthorizedException khi email không tồn tại hoặc sai mật khẩu', async () => {
    // Arrange
    const { db, query, transaction } = createMockDb();
    const service = new AuthService(db, mockConfig);
    query.mockResolvedValueOnce([]); // Không tìm thấy user

    // Act & Assert
    await expect(
      service.login({
        email: 'missing@iris.test',
        password: 'WrongPassword123!',
        client_type: 'web',
      }),
    ).rejects.toThrow(UnauthorizedException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('[Abnormal] login chặn tài khoản đang bị khóa và trả rõ lý do khóa', async () => {
    // Arrange
    const { db, query, transaction } = createMockDb();
    const service = new AuthService(db, mockConfig);
    const passwordHash = await hashPassword('StrongPassword123!');
    const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    query.mockResolvedValueOnce([
      {
        id: 'u-locked',
        password_hash: passwordHash,
        disabled: true,
        disabled_from: null,
        disabled_until: future,
        disabled_reason: 'Vi phạm nội quy',
      },
    ]);

    // Act & Assert
    await expect(
      service.login({
        email: 'locked@iris.test',
        password: 'StrongPassword123!',
        client_type: 'web',
      }),
    ).rejects.toThrow('Vi phạm nội quy');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('[Boundary] login tự động mở khóa khi disabled_until đã quá hạn (<= hiện tại) và cấp phiên mới', async () => {
    // Arrange
    const { db, query, txQuery, transaction } = createMockDb();
    const service = new AuthService(db, mockConfig);
    const passwordHash = await hashPassword('StrongPassword123!');
    const past = new Date(Date.now() - 60 * 1000).toISOString();
    query
      .mockResolvedValueOnce([
        {
          id: 'u-expired-lock',
          password_hash: passwordHash,
          disabled: true,
          disabled_from: null,
          disabled_until: past,
          disabled_reason: 'Khóa tạm thời',
        },
      ])
      .mockResolvedValueOnce([]); // UPDATE users SET disabled=false
    txQuery
      .mockResolvedValueOnce([{ id: 'u-expired-lock' }]) // SELECT ... FOR UPDATE
      .mockResolvedValueOnce([]) // INSERT sessions
      .mockResolvedValueOnce([]) // INSERT refresh_tokens
      .mockResolvedValueOnce([{ id: 'u-expired-lock', email: 'unlock@iris.test', display_name: 'Học viên B' }])
      .mockResolvedValueOnce([{ role: 'STUDENT' }]);

    // Act
    const result = await service.login({
      email: 'unlock@iris.test',
      password: 'StrongPassword123!',
      client_type: 'web',
    });

    // Assert
    expect(query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('UPDATE users SET disabled=false'),
      ['u-expired-lock'],
    );
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(result.user.id).toBe('u-expired-lock');
  });

  it('[Abnormal] refresh thu hồi toàn bộ phiên nếu phát hiện replay refresh token đã tiêu thụ', async () => {
    // Arrange
    const { db, txQuery } = createMockDb();
    const service = new AuthService(db, mockConfig);
    const replayToken = 'a'.repeat(64);
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    txQuery
      .mockResolvedValueOnce([
        { id: 'sess-1', user_id: 'u-1', client_type: 'web', revoked_at: null, expires_at: future },
      ])
      .mockResolvedValueOnce([{ id: 'u-1', disabled: false }])
      .mockResolvedValueOnce([{ consumed_at: new Date().toISOString() }]) // Token đã dùng trước đó
      .mockResolvedValueOnce([]); // UPDATE sessions SET revoked_at=now()

    // Act & Assert
    await expect(service.refresh(replayToken, 'web')).rejects.toThrow(UnauthorizedException);
    expect(txQuery).toHaveBeenCalledWith(
      'UPDATE sessions SET revoked_at=now() WHERE id=$1',
      ['sess-1'],
    );
  });
});
