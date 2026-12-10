import { describe, it, expect } from "vitest";
import { calcHome } from "../../pages/FinancialTool.jsx";
const R = { intenseDaily: 678.77, highDaily: 368.67, iuUnit: 7.07, igUnit: 3.61 };
describe("blended intense weekly units", () => {
  it("bills U2/U3 weekly units averaged per day", () => {
    const m = calcHome({ nHigh:0, nIntense:1, groupHrs:0, billingType:"blended", blendedMode:"weekly", u2UnitsPerWeek:400, u3UnitsPerWeek:100 }, 18, R);
    expect(m.rev).toBeCloseTo((400*7.07 + 100*3.61)/7, 4);
  });
  it("24-hour default is unchanged", () => {
    const m = calcHome({ nHigh:0, nIntense:1, groupHrs:0, billingType:"blended" }, 18, R);
    expect(m.rev).toBeCloseTo(24*7.07*4, 4);
  });
});
