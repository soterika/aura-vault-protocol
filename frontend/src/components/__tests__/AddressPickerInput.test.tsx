import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import AddressPickerInput from "../AddressPickerInput";
import type { AddressEntry } from "@/lib/useAddressBook";

let mockEntries: AddressEntry[] = [];

vi.mock("@/lib/useAddressBook", () => ({
  useAddressBook: () => ({
    entries: mockEntries,
    search: (q: string) =>
      mockEntries.filter(
        (e) =>
          e.label.toLowerCase().includes(q.toLowerCase()) ||
          e.address.toLowerCase().includes(q.toLowerCase())
      ),
  }),
}));

const KEY_1 = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
const KEY_2 = "GB7TAYRUZGE6TVT7NHP5SMIZRNQA6PLM423EYISAOAP3MKYIQMVYP2JO";
const MANUAL_KEY = "GCZST3XVCDTUJ76ZAV2HA72KYQM4Y46Q645562222222222222222222";

describe("AddressPickerInput", () => {
  beforeEach(() => {
    mockEntries = [
      { id: "1", label: "Treasury", address: KEY_1 },
      { id: "2", label: "Operations", address: KEY_2 },
    ];
  });

  it("associates selection with full public key and updates visible alias on rename", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <AddressPickerInput value="" onChange={onChange} />
    );

    const input = screen.getByRole("textbox");
    fireEvent.focus(input);
    fireEvent.mouseDown(screen.getByText("Treasury"));

    expect(onChange).toHaveBeenCalledWith(KEY_1);

    rerender(<AddressPickerInput value={KEY_1} onChange={onChange} />);
    expect(screen.getByTestId("selected-alias")).toHaveTextContent(
      "Selected: Treasury"
    );

    // Rename contact in address book
    mockEntries = [
      { id: "1", label: "Main Treasury", address: KEY_1 },
      { id: "2", label: "Operations", address: KEY_2 },
    ];
    rerender(<AddressPickerInput value={KEY_1} onChange={onChange} />);

    expect(screen.getByTestId("selected-alias")).toHaveTextContent(
      "Selected: Main Treasury"
    );
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("requires explicit reselection when selected contact destination changes", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <AddressPickerInput value="" onChange={onChange} />
    );

    fireEvent.focus(screen.getByRole("textbox"));
    fireEvent.mouseDown(screen.getByText("Treasury"));
    expect(onChange).toHaveBeenLastCalledWith(KEY_1);

    rerender(<AddressPickerInput value={KEY_1} onChange={onChange} />);

    // Replace destination address for the selected contact
    mockEntries = [
      { id: "1", label: "Treasury", address: KEY_2 },
      { id: "2", label: "Operations", address: KEY_2 },
    ];
    rerender(<AddressPickerInput value={KEY_1} onChange={onChange} />);

    expect(onChange).toHaveBeenLastCalledWith("");
    expect(screen.queryByTestId("selected-alias")).not.toBeInTheDocument();
  });

  it("requires explicit reselection when selected contact is removed", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <AddressPickerInput value="" onChange={onChange} />
    );

    fireEvent.focus(screen.getByRole("textbox"));
    fireEvent.mouseDown(screen.getByText("Treasury"));
    expect(onChange).toHaveBeenLastCalledWith(KEY_1);

    rerender(<AddressPickerInput value={KEY_1} onChange={onChange} />);

    // Remove selected contact
    mockEntries = [{ id: "2", label: "Operations", address: KEY_2 }];
    rerender(<AddressPickerInput value={KEY_1} onChange={onChange} />);

    expect(onChange).toHaveBeenLastCalledWith("");
    expect(screen.queryByTestId("selected-alias")).not.toBeInTheDocument();
  });

  it("preserves manually entered addresses when address book changes", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <AddressPickerInput value="" onChange={onChange} />
    );

    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: MANUAL_KEY } });
    expect(onChange).toHaveBeenLastCalledWith(MANUAL_KEY);

    rerender(<AddressPickerInput value={MANUAL_KEY} onChange={onChange} />);

    // Edit and remove contacts
    mockEntries = [];
    rerender(<AddressPickerInput value={MANUAL_KEY} onChange={onChange} />);

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(input).toHaveValue(MANUAL_KEY);
  });
});
