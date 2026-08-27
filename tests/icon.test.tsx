import { render } from "@solidjs/testing-library";
import { Icon } from "../src/ui/components/Icon";

describe("Icon", () => {
  it("keeps a visible path in every repeated icon instance", () => {
    const { container } = render(() => (
      <div>
        <Icon name="clock" />
        <Icon name="clock" />
      </div>
    ));

    const icons = container.querySelectorAll("svg.icon-tabler");

    expect(icons).toHaveLength(2);
    expect(Array.from(icons).every((icon) => icon.querySelector("path"))).toBe(
      true,
    );
  });
});
