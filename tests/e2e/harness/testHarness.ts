/**
 * testHarness.ts
 * Zero external dependency test harness and assertion library for E2E testing.
 * Supports: describe, it, test, beforeAll, afterAll, beforeEach, afterEach,
 * nested suites, async/await timeouts, comprehensive assertions, and ANSI reporting.
 */

// ANSI color escape codes
export const colors = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  italic: "\x1b[3m",
  underline: "\x1b[4m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  gray: "\x1b[90m",
  bgRed: "\x1b[41m",
  bgGreen: "\x1b[42m",
};

export type TestHook = () => void | Promise<void>;
export type TestFn = () => void | Promise<void>;

export interface TestCase {
  name: string;
  fn: TestFn;
  timeoutMs: number;
  skip?: boolean;
  only?: boolean;
  parentSuite: TestSuite;
  durationMs?: number;
  error?: Error;
  status: "pending" | "passed" | "failed" | "skipped";
}

export interface TestSuite {
  name: string;
  parentSuite?: TestSuite;
  suites: TestSuite[];
  tests: TestCase[];
  beforeAllHooks: TestHook[];
  afterAllHooks: TestHook[];
  beforeEachHooks: TestHook[];
  afterEachHooks: TestHook[];
  skip?: boolean;
  only?: boolean;
}

export interface TestRunSummary {
  totalSuites: number;
  totalTests: number;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  success: boolean;
  failures: Array<{
    suitePath: string;
    testName: string;
    error: Error;
    durationMs: number;
  }>;
}

// Global registry of suites
class TestRegistry {
  private rootSuites: TestSuite[] = [];
  private currentSuite: TestSuite | null = null;
  private hasOnlyTests = false;

  public getCurrentSuite(): TestSuite | null {
    return this.currentSuite;
  }

  public setCurrentSuite(suite: TestSuite | null): void {
    this.currentSuite = suite;
  }

  public registerRootSuite(suite: TestSuite): void {
    this.rootSuites.push(suite);
  }

  public getRootSuites(): TestSuite[] {
    return this.rootSuites;
  }

  public setHasOnly(value: boolean): void {
    this.hasOnlyTests = value;
  }

  public getHasOnly(): boolean {
    return this.hasOnlyTests;
  }

  public reset(): void {
    this.rootSuites = [];
    this.currentSuite = null;
    this.hasOnlyTests = false;
  }
}

export const registry = new TestRegistry();

function createSuite(name: string, parentSuite?: TestSuite): TestSuite {
  return {
    name,
    parentSuite,
    suites: [],
    tests: [],
    beforeAllHooks: [],
    afterAllHooks: [],
    beforeEachHooks: [],
    afterEachHooks: [],
  };
}

export interface DescribeFn {
  (name: string, fn: () => void | Promise<void>): void;
  skip: (name: string, fn: () => void | Promise<void>) => void;
  only: (name: string, fn: () => void | Promise<void>) => void;
}

export interface ItFn {
  (name: string, fn: TestFn, timeoutMs?: number): void;
  skip: (name: string, fn: TestFn, timeoutMs?: number) => void;
  only: (name: string, fn: TestFn, timeoutMs?: number) => void;
}

export const describe: DescribeFn = function (
  name: string,
  fn: () => void | Promise<void>
): void {
  const parent = registry.getCurrentSuite();
  const suite = createSuite(name, parent || undefined);

  if (parent) {
    parent.suites.push(suite);
  } else {
    registry.registerRootSuite(suite);
  }

  registry.setCurrentSuite(suite);
  try {
    const res = fn();
    if (res instanceof Promise) {
      throw new Error(`describe() block "${name}" must be synchronous`);
    }
  } finally {
    registry.setCurrentSuite(parent);
  }
} as DescribeFn;

describe.skip = function (name: string, fn: () => void | Promise<void>): void {
  const parent = registry.getCurrentSuite();
  const suite = createSuite(name, parent || undefined);
  suite.skip = true;

  if (parent) {
    parent.suites.push(suite);
  } else {
    registry.registerRootSuite(suite);
  }

  registry.setCurrentSuite(suite);
  try {
    fn();
  } finally {
    registry.setCurrentSuite(parent);
  }
};

describe.only = function (name: string, fn: () => void | Promise<void>): void {
  const parent = registry.getCurrentSuite();
  const suite = createSuite(name, parent || undefined);
  suite.only = true;
  registry.setHasOnly(true);

  if (parent) {
    parent.suites.push(suite);
  } else {
    registry.registerRootSuite(suite);
  }

  registry.setCurrentSuite(suite);
  try {
    fn();
  } finally {
    registry.setCurrentSuite(parent);
  }
};

export const it: ItFn = function (
  name: string,
  fn: TestFn,
  timeoutMs = 10000
): void {
  const currentSuite = registry.getCurrentSuite();
  if (!currentSuite) {
    throw new Error(`Test "${name}" must be defined inside a describe() block`);
  }

  const testCase: TestCase = {
    name,
    fn,
    timeoutMs,
    parentSuite: currentSuite,
    status: "pending",
  };

  currentSuite.tests.push(testCase);
} as ItFn;

it.skip = function (name: string, fn: TestFn, timeoutMs = 10000): void {
  const currentSuite = registry.getCurrentSuite();
  if (!currentSuite) {
    throw new Error(`Test "${name}" must be defined inside a describe() block`);
  }

  currentSuite.tests.push({
    name,
    fn,
    timeoutMs,
    skip: true,
    parentSuite: currentSuite,
    status: "skipped",
  });
};

it.only = function (name: string, fn: TestFn, timeoutMs = 10000): void {
  const currentSuite = registry.getCurrentSuite();
  if (!currentSuite) {
    throw new Error(`Test "${name}" must be defined inside a describe() block`);
  }

  registry.setHasOnly(true);
  currentSuite.tests.push({
    name,
    fn,
    timeoutMs,
    only: true,
    parentSuite: currentSuite,
    status: "pending",
  });
};

export const test = it;

export function beforeAll(fn: TestHook): void {
  const current = registry.getCurrentSuite();
  if (!current) throw new Error("beforeAll must be called inside describe()");
  current.beforeAllHooks.push(fn);
}

export function afterAll(fn: TestHook): void {
  const current = registry.getCurrentSuite();
  if (!current) throw new Error("afterAll must be called inside describe()");
  current.afterAllHooks.push(fn);
}

export function beforeEach(fn: TestHook): void {
  const current = registry.getCurrentSuite();
  if (!current) throw new Error("beforeEach must be called inside describe()");
  current.beforeEachHooks.push(fn);
}

export function afterEach(fn: TestHook): void {
  const current = registry.getCurrentSuite();
  if (!current) throw new Error("afterEach must be called inside describe()");
  current.afterEachHooks.push(fn);
}

// Deep equality comparison
export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;

  if (a === null || typeof a !== "object" || b === null || typeof b !== "object") {
    return false;
  }

  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }

  if (a instanceof RegExp && b instanceof RegExp) {
    return a.source === b.source && a.flags === b.flags;
  }

  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }

  if (Array.isArray(a) || Array.isArray(b)) return false;

  if (a instanceof Set && b instanceof Set) {
    if (a.size !== b.size) return false;
    for (const item of a) {
      let found = false;
      for (const other of b) {
        if (deepEqual(item, other)) {
          found = true;
          break;
        }
      }
      if (!found) return false;
    }
    return true;
  }

  if (a instanceof Map && b instanceof Map) {
    if (a.size !== b.size) return false;
    for (const [key, val] of a) {
      if (!b.has(key)) return false;
      if (!deepEqual(val, b.get(key))) return false;
    }
    return true;
  }

  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);

  if (keysA.length !== keysB.length) return false;

  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (!deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) {
      return false;
    }
  }

  return true;
}

// Pretty print values for assertion failures
export function formatValue(val: unknown): string {
  if (val === undefined) return "undefined";
  if (val === null) return "null";
  if (typeof val === "string") return `"${val}"`;
  if (typeof val === "function") return `[Function: ${val.name || "anonymous"}]`;
  if (typeof val === "symbol") return val.toString();
  if (val instanceof Error) return `${val.name}: ${val.message}`;
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}

export class AssertionError extends Error {
  public actual: unknown;
  public expected: unknown;
  public matcherName: string;

  constructor(message: string, actual?: unknown, expected?: unknown, matcherName = "") {
    super(message);
    this.name = "AssertionError";
    this.actual = actual;
    this.expected = expected;
    this.matcherName = matcherName;
  }
}

export class Matcher<T> {
  constructor(
    private readonly actual: T,
    private readonly isNot = false
  ) {}

  public get not(): Matcher<T> {
    return new Matcher(this.actual, !this.isNot);
  }

  private fail(msg: string, expected?: unknown): void {
    throw new AssertionError(msg, this.actual, expected);
  }

  public toBe(expected: unknown): void {
    const pass = Object.is(this.actual, expected);
    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected value NOT to be ${formatValue(expected)}`
          : `Expected: ${formatValue(expected)}\nReceived: ${formatValue(this.actual)}`,
        expected
      );
    }
  }

  public toEqual(expected: unknown): void {
    const pass = deepEqual(this.actual, expected);
    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected value NOT to equal deep:\n${formatValue(expected)}`
          : `Expected deep equality:\nExpected:\n${formatValue(expected)}\n\nReceived:\n${formatValue(this.actual)}`,
        expected
      );
    }
  }

  public toBeDefined(): void {
    const pass = this.actual !== undefined;
    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected value to be undefined, but received ${formatValue(this.actual)}`
          : `Expected value to be defined, but received undefined`
      );
    }
  }

  public toBeUndefined(): void {
    const pass = this.actual === undefined;
    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected value NOT to be undefined`
          : `Expected undefined, but received ${formatValue(this.actual)}`
      );
    }
  }

  public toBeNull(): void {
    const pass = this.actual === null;
    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected value NOT to be null`
          : `Expected null, but received ${formatValue(this.actual)}`
      );
    }
  }

  public toBeTruthy(): void {
    const pass = Boolean(this.actual);
    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected value NOT to be truthy, but received ${formatValue(this.actual)}`
          : `Expected truthy value, but received ${formatValue(this.actual)}`
      );
    }
  }

  public toBeFalsy(): void {
    const pass = !this.actual;
    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected value NOT to be falsy, but received ${formatValue(this.actual)}`
          : `Expected falsy value, but received ${formatValue(this.actual)}`
      );
    }
  }

  public toBeGreaterThan(n: number): void {
    const actualNum = Number(this.actual);
    const pass = actualNum > n;
    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected ${actualNum} NOT to be greater than ${n}`
          : `Expected ${actualNum} to be greater than ${n}`,
        n
      );
    }
  }

  public toBeGreaterThanOrEqual(n: number): void {
    const actualNum = Number(this.actual);
    const pass = actualNum >= n;
    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected ${actualNum} NOT to be greater than or equal to ${n}`
          : `Expected ${actualNum} to be greater than or equal to ${n}`,
        n
      );
    }
  }

  public toBeLessThan(n: number): void {
    const actualNum = Number(this.actual);
    const pass = actualNum < n;
    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected ${actualNum} NOT to be less than ${n}`
          : `Expected ${actualNum} to be less than ${n}`,
        n
      );
    }
  }

  public toBeLessThanOrEqual(n: number): void {
    const actualNum = Number(this.actual);
    const pass = actualNum <= n;
    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected ${actualNum} NOT to be less than or equal to ${n}`
          : `Expected ${actualNum} to be less than or equal to ${n}`,
        n
      );
    }
  }

  public toBeCloseTo(expected: number, numDigits = 2): void {
    const actualNum = Number(this.actual);
    const pass = Math.abs(actualNum - expected) < Math.pow(10, -numDigits) / 2;
    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected ${actualNum} NOT to be close to ${expected} (precision: ${numDigits} digits)`
          : `Expected ${actualNum} to be close to ${expected} (precision: ${numDigits} digits)`,
        expected
      );
    }
  }

  public toContain(item: unknown): void {
    let pass = false;
    if (typeof this.actual === "string") {
      pass = this.actual.includes(String(item));
    } else if (Array.isArray(this.actual)) {
      pass = this.actual.some((el) => deepEqual(el, item));
    } else if (this.actual instanceof Set) {
      for (const el of this.actual) {
        if (deepEqual(el, item)) {
          pass = true;
          break;
        }
      }
    } else if (this.actual instanceof Map) {
      pass = this.actual.has(item);
    } else {
      this.fail(`toContain can only be used on strings, arrays, Sets, or Maps`);
    }

    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected collection NOT to contain ${formatValue(item)}`
          : `Expected collection to contain ${formatValue(item)}\nCollection: ${formatValue(this.actual)}`,
        item
      );
    }
  }

  public toHaveLength(len: number): void {
    const actualAny = this.actual as { length?: number; size?: number };
    const length = actualAny?.length !== undefined ? actualAny.length : actualAny?.size;
    const pass = length === len;
    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected length NOT to be ${len}`
          : `Expected length: ${len}\nReceived length: ${length}`,
        len
      );
    }
  }

  public toHaveProperty(property: string, value?: unknown): void {
    const parts = property.split(".");
    let curr: unknown = this.actual;
    let found = true;

    for (const part of parts) {
      if (curr === null || typeof curr !== "object" || !(part in (curr as object))) {
        found = false;
        break;
      }
      curr = (curr as Record<string, unknown>)[part];
    }

    let pass = found;
    if (found && arguments.length > 1) {
      pass = deepEqual(curr, value);
    }

    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected NOT to have property "${property}"${arguments.length > 1 ? ` with value ${formatValue(value)}` : ""}`
          : arguments.length > 1
            ? `Expected property "${property}" with value:\n${formatValue(value)}\nReceived:\n${formatValue(curr)}`
            : `Expected object to have property "${property}"`,
        value
      );
    }
  }

  public toMatch(pattern: RegExp | string): void {
    const str = String(this.actual);
    const pass = typeof pattern === "string" ? str.includes(pattern) : pattern.test(str);
    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected string NOT to match ${pattern}`
          : `Expected: ${pattern}\nReceived: "${str}"`,
        pattern
      );
    }
  }

  public toThrow(expectedError?: string | RegExp | ((err: unknown) => boolean) | { new (...args: any[]): Error }): void {
    if (typeof this.actual !== "function") {
      this.fail("toThrow() matcher requires actual value to be a function");
    }

    let threw = false;
    let error: unknown = null;

    try {
      (this.actual as Function)();
    } catch (e) {
      threw = true;
      error = e;
    }

    let matchesExpected = true;
    if (threw && expectedError !== undefined) {
      if (typeof expectedError === "string") {
        const msg = error instanceof Error ? error.message : String(error);
        matchesExpected = msg.includes(expectedError);
      } else if (expectedError instanceof RegExp) {
        const msg = error instanceof Error ? error.message : String(error);
        matchesExpected = expectedError.test(msg);
      } else if (typeof expectedError === "function") {
        if (expectedError.prototype instanceof Error || expectedError === Error) {
          matchesExpected = error instanceof expectedError;
        } else {
          matchesExpected = (expectedError as (err: unknown) => boolean)(error);
        }
      }
    }

    const pass = threw && matchesExpected;
    if (this.isNot ? pass : !pass) {
      this.fail(
        this.isNot
          ? `Expected function NOT to throw ${expectedError ? formatValue(expectedError) : "an error"}`
          : !threw
            ? `Expected function to throw an error, but it returned without throwing`
            : `Function threw error "${error instanceof Error ? error.message : String(error)}", which did not match expected criteria: ${formatValue(expectedError)}`,
        expectedError
      );
    }
  }
}

export class AsyncMatcher<T> {
  constructor(
    private readonly promise: Promise<T>,
    private readonly isRejection: boolean
  ) {}

  public async toThrow(
    expectedError?: string | RegExp | ((err: unknown) => boolean) | { new (...args: any[]): Error }
  ): Promise<void> {
    if (!this.isRejection) {
      throw new Error("toThrow on resolves is not supported; use rejects.toThrow");
    }

    let rejected = false;
    let error: unknown = null;

    try {
      await this.promise;
    } catch (e) {
      rejected = true;
      error = e;
    }

    if (!rejected) {
      throw new AssertionError(
        "Expected promise to reject, but it resolved successfully"
      );
    }

    let matches = true;
    if (expectedError !== undefined) {
      const msg = error instanceof Error ? error.message : String(error);
      if (typeof expectedError === "string") {
        matches = msg.includes(expectedError);
      } else if (expectedError instanceof RegExp) {
        matches = expectedError.test(msg);
      } else if (typeof expectedError === "function") {
        if (expectedError.prototype instanceof Error || expectedError === Error) {
          matches = error instanceof expectedError;
        } else {
          matches = (expectedError as (err: unknown) => boolean)(error);
        }
      }
    }

    if (!matches) {
      throw new AssertionError(
        `Promise rejected with: "${error instanceof Error ? error.message : String(error)}", but it did not match expected: ${formatValue(expectedError)}`,
        error,
        expectedError
      );
    }
  }

  public async toBe(expected: unknown): Promise<void> {
    const val = await this.resolveOrReject();
    new Matcher(val).toBe(expected);
  }

  public async toEqual(expected: unknown): Promise<void> {
    const val = await this.resolveOrReject();
    new Matcher(val).toEqual(expected);
  }

  public async toContain(item: unknown): Promise<void> {
    const val = await this.resolveOrReject();
    new Matcher(val).toContain(item);
  }

  private async resolveOrReject(): Promise<unknown> {
    if (this.isRejection) {
      try {
        await this.promise;
        throw new AssertionError("Expected promise to reject, but it resolved");
      } catch (err) {
        if (err instanceof AssertionError) throw err;
        return err;
      }
    } else {
      return await this.promise;
    }
  }
}

export function expect<T>(actual: T): Matcher<T> & {
  rejects: AsyncMatcher<T>;
  resolves: AsyncMatcher<T>;
} {
  const matcher = new Matcher(actual) as any;
  if (actual instanceof Promise) {
    matcher.rejects = new AsyncMatcher(actual, true);
    matcher.resolves = new AsyncMatcher(actual, false);
  }
  return matcher;
}

// Timeout wrapper helper
async function runWithTimeout<T>(fn: () => Promise<T> | T, timeoutMs: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Test timed out after ${timeoutMs} ms: ${label}`));
    }, timeoutMs);
  });

  try {
    const res = await Promise.race([Promise.resolve(fn()), timeoutPromise]);
    return res;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Hierarchy helper for hooks
function collectBeforeEachHooks(suite: TestSuite): TestHook[] {
  const hooks: TestHook[] = [];
  let curr: TestSuite | undefined = suite;
  const chain: TestSuite[] = [];
  while (curr) {
    chain.unshift(curr);
    curr = curr.parentSuite;
  }
  for (const s of chain) {
    hooks.push(...s.beforeEachHooks);
  }
  return hooks;
}

function collectAfterEachHooks(suite: TestSuite): TestHook[] {
  const hooks: TestHook[] = [];
  let curr: TestSuite | undefined = suite;
  while (curr) {
    hooks.push(...curr.afterEachHooks);
    curr = curr.parentSuite;
  }
  return hooks;
}

function getSuitePath(suite: TestSuite): string {
  const names: string[] = [];
  let curr: TestSuite | undefined = suite;
  while (curr) {
    names.unshift(curr.name);
    curr = curr.parentSuite;
  }
  return names.join(" > ");
}

export interface RunOptions {
  grep?: string;
  silent?: boolean;
}

function countMatchingTests(suite: TestSuite, grep?: string): number {
  let count = 0;
  const suitePath = getSuitePath(suite);

  for (const test of suite.tests) {
    const fullTestName = `${suitePath} > ${test.name}`;
    if (!grep || fullTestName.toLowerCase().includes(grep.toLowerCase())) {
      count++;
    }
  }

  for (const child of suite.suites) {
    count += countMatchingTests(child, grep);
  }

  return count;
}

export async function runSuite(
  suite: TestSuite,
  summary: TestRunSummary,
  options: RunOptions = {},
  depth = 0
): Promise<void> {
  const indent = "  ".repeat(depth);
  const suitePath = getSuitePath(suite);

  // If grep is active and this suite (including children) has 0 matching tests, skip it completely
  if (options.grep && countMatchingTests(suite, options.grep) === 0) {
    return;
  }

  if (!options.silent) {
    console.log(`\n${indent}${colors.bold}${colors.cyan}${suite.name}${colors.reset}`);
  }
  summary.totalSuites++;

  // Run beforeAll hooks
  for (const hook of suite.beforeAllHooks) {
    try {
      await runWithTimeout(() => hook(), 15000, `beforeAll in ${suitePath}`);
    } catch (err: any) {
      console.error(`${indent}  ${colors.red}✗ beforeAll hook failed in ${suitePath}: ${err.message}${colors.reset}`);
      throw err;
    }
  }

  const beforeEachHooks = collectBeforeEachHooks(suite);
  const afterEachHooks = collectAfterEachHooks(suite);

  // Execute tests in this suite
  for (const test of suite.tests) {
    const fullTestName = `${suitePath} > ${test.name}`;

    // Filter by grep if specified
    if (options.grep && !fullTestName.toLowerCase().includes(options.grep.toLowerCase())) {
      continue;
    }

    // Check skip or only rules
    const isSkipped = suite.skip || test.skip || (registry.getHasOnly() && !test.only && !suite.only);

    summary.totalTests++;
    if (isSkipped) {
      test.status = "skipped";
      summary.skipped++;
      if (!options.silent) {
        console.log(`${indent}  ${colors.yellow}○ ${test.name} (skipped)${colors.reset}`);
      }
      continue;
    }

    const testStartTime = Date.now();
    try {
      // Run beforeEach hooks
      for (const hook of beforeEachHooks) {
        await runWithTimeout(() => hook(), 10000, `beforeEach for ${test.name}`);
      }

      // Run actual test
      await runWithTimeout(() => test.fn(), test.timeoutMs, test.name);

      test.durationMs = Date.now() - testStartTime;
      test.status = "passed";
      summary.passed++;

      if (!options.silent) {
        const timeStr = test.durationMs > 100 ? ` (${test.durationMs}ms)` : "";
        console.log(`${indent}  ${colors.green}✓${colors.reset} ${colors.gray}${test.name}${colors.reset}${colors.dim}${timeStr}${colors.reset}`);
      }
    } catch (err: any) {
      test.durationMs = Date.now() - testStartTime;
      test.status = "failed";
      test.error = err instanceof Error ? err : new Error(String(err));
      summary.failed++;

      summary.failures.push({
        suitePath,
        testName: test.name,
        error: test.error,
        durationMs: test.durationMs,
      });

      if (!options.silent) {
        console.log(`${indent}  ${colors.red}✗ ${test.name} (${test.durationMs}ms)${colors.reset}`);
        console.log(`${indent}    ${colors.red}${test.error.message}${colors.reset}`);
        if (test.error.stack) {
          const stackLines = test.error.stack
            .split("\n")
            .slice(1, 4)
            .map((line) => `${indent}    ${colors.gray}${line.trim()}${colors.reset}`)
            .join("\n");
          console.log(stackLines);
        }
      }
    } finally {
      // Run afterEach hooks
      for (const hook of afterEachHooks) {
        try {
          await runWithTimeout(() => hook(), 10000, `afterEach for ${test.name}`);
        } catch (err: any) {
          console.error(`${indent}  ${colors.red}afterEach hook failed: ${err.message}${colors.reset}`);
        }
      }
    }
  }

  // Execute child suites
  for (const childSuite of suite.suites) {
    await runSuite(childSuite, summary, options, depth + 1);
  }

  // Run afterAll hooks
  for (const hook of suite.afterAllHooks) {
    try {
      await runWithTimeout(() => hook(), 15000, `afterAll in ${suitePath}`);
    } catch (err: any) {
      console.error(`${indent}  ${colors.red}✗ afterAll hook failed in ${suitePath}: ${err.message}${colors.reset}`);
      throw err;
    }
  }
}

export async function runAllSuites(options: RunOptions = {}): Promise<TestRunSummary> {
  const startTime = Date.now();
  const summary: TestRunSummary = {
    totalSuites: 0,
    totalTests: 0,
    passed: 0,
    failed: 0,
    skipped: 0,
    durationMs: 0,
    success: false,
    failures: [],
  };

  const rootSuites = registry.getRootSuites();
  for (const suite of rootSuites) {
    await runSuite(suite, summary, options, 0);
  }

  summary.durationMs = Date.now() - startTime;
  summary.success = summary.failed === 0;

  if (!options.silent) {
    console.log("\n" + "=".repeat(70));
    console.log(
      `${colors.bold}Test Execution Summary:${colors.reset} ` +
      `${summary.success ? colors.green + "PASSED" : colors.red + "FAILED"}${colors.reset}`
    );
    console.log(`Suites:   ${summary.totalSuites}`);
    console.log(`Tests:    ${colors.bold}${summary.totalTests}${colors.reset} total | ` +
      `${colors.green}${summary.passed} passed${colors.reset} | ` +
      `${summary.failed > 0 ? colors.red : colors.gray}${summary.failed} failed${colors.reset} | ` +
      `${summary.skipped > 0 ? colors.yellow : colors.gray}${summary.skipped} skipped${colors.reset}`);
    console.log(`Duration: ${(summary.durationMs / 1000).toFixed(2)}s`);
    console.log("=".repeat(70) + "\n");
  }

  return summary;
}
