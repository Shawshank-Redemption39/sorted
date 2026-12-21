import { describe, expect, it } from "vitest";
import { dishWithIngredients, dishWithAmounts, gramsText, halves, ingredientAmount } from "./amounts.ts";
import { DISHES, ing } from "./fixtures.ts";
import { spokenName } from "../conversation/cook.ts";

describe("how much to make", () => {
  it("rounds the way a kitchen measures", () => {
    expect(halves(1)).toBe("1");
    expect(halves(1.4)).toBe("1½");
    expect(halves(0.2)).toBe("½");
    expect(gramsText(180)).toBe("200 g");
    expect(gramsText(1210)).toBe("1.2 kg");
  });

  it("dal and rice in cups, atta in rotis, vegetables in pieces, paneer in grams", () => {
    expect(dishWithAmounts(DISHES.rajma!, 4, spokenName)).toBe("Rajma: 1 cup rajma");
    expect(dishWithAmounts(DISHES.jeera_rice!, 4, spokenName)).toBe("Jeera rice: 1½ cup chawal");
    expect(dishWithAmounts(DISHES.roti!, 4, spokenName)).toBe("Roti: 12");
    expect(dishWithAmounts(DISHES.aloo_gobi!, 4, spokenName)).toBe("Aloo gobi: 3 aloo, 1 gobi");
    expect(dishWithAmounts(DISHES.matar_paneer!, 4, spokenName)).toBe("Matar paneer: 250 g paneer, 250 g matar");
  });

  it("scales with the people eating", () => {
    expect(dishWithAmounts(DISHES.rajma!, 2, spokenName)).toBe("Rajma: ½ cup rajma");
    expect(dishWithAmounts(DISHES.roti!, 6, spokenName)).toBe("Roti: 18");
    expect(dishWithAmounts(DISHES.aloo_gobi!, 8, spokenName)).toBe("Aloo gobi: 6 aloo, 2 gobi");
  });

  it("says nothing it doesn't know", () => {
    expect(dishWithAmounts(DISHES.kadhi!, 4, spokenName)).toBe("Nani's kadhi");
    expect(ingredientAmount(ing("salt", "Salt"), 4, spokenName)).toBeNull();
    expect(ingredientAmount(ing("atta", "Atta", [], { shelf: "grains", grams4: 400 }), 4, spokenName, "aloo_paratha")).toBe("400 g atta");
  });
});

describe("every ingredient, for the cook's check", () => {
  it("names each ingredient, with how much when known", () => {
    expect(dishWithIngredients(DISHES.matar_paneer!, 4, spokenName)).toBe("Matar paneer: 250 g paneer, 250 g matar, 2 tamatar");
    expect(dishWithIngredients(DISHES.rajma!, 4, spokenName)).toBe("Rajma: 1 cup rajma, 2 pyaz, 2 tamatar");
    expect(dishWithIngredients(DISHES.roti!, 4, spokenName)).toBe("Roti: 12");
    expect(dishWithIngredients({ ...DISHES.rajma!, ingredients: [...DISHES.rajma!.ingredients, ing("ginger", "Ginger", ["adrak"])] }, 4, spokenName)).toBe("Rajma: 1 cup rajma, 2 pyaz, 2 tamatar, adrak");
    expect(dishWithIngredients(DISHES.kadhi!, 4, spokenName)).toBe("Nani's kadhi");
  });

  it("leaves out what the home asked to leave out", () => {
    expect(dishWithIngredients({ ...DISHES.rajma!, left_out: [DISHES.rajma!.ingredients[1]!] }, 4, spokenName)).toBe("Rajma: 1 cup rajma, 2 tamatar");
  });
});
