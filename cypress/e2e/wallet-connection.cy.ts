describe("Wallet Connection", () => {
  beforeEach(() => {
    cy.interceptVaultApis();
    cy.visit("/");
  });

  it("shows connect button when wallet is not connected", () => {
    cy.get("[data-cy=connect-wallet-btn]").should("be.visible");
    cy.get("[data-cy=wallet-address]").should("not.exist");
  });

  it("connects wallet and displays truncated address", () => {
    cy.connectWallet();
    cy.get("[data-cy=wallet-address]").should("contain", "GABC12");
  });

  it("disconnects wallet and returns to initial state", () => {
    cy.connectWallet();
    cy.disconnectWallet();
    cy.get("[data-cy=connect-wallet-btn]").should("be.visible");
    cy.get("[data-cy=wallet-address]").should("not.exist");
  });

  it("shows network badge after connecting", () => {
    cy.connectWallet();
    cy.get("[data-cy=network-badge]").should("contain.text", "TESTNET");
  });

  it("hides portfolio section before connecting", () => {
    cy.get("[data-cy=portfolio-section]").should("not.exist");
  });

  it("reactively shows and hides the portfolio with wallet state", () => {
    cy.get("[data-cy=portfolio-section]").should("not.exist");
    cy.connectWallet();
    cy.get("[data-cy=portfolio-section]").should("be.visible");
    cy.get("[data-cy=stat-tvl]").should("be.visible");
    cy.disconnectWallet();
    cy.get("[data-cy=portfolio-section]").should("not.exist");
  });

  it("restores a saved Freighter session", () => {
    cy.window().then((win) => {
      (win as any).freighterApi = {
        isConnected: cy.stub().resolves(true),
        getPublicKey: cy.stub().resolves("GABC1234TESTPUBLICKEY"),
      };
      win.localStorage.setItem(
        "aura_wallet_state",
        JSON.stringify({ type: "freighter", address: "GABC1234TESTPUBLICKEY", network: "TESTNET", connected: true })
      );
    });
    cy.reload();
    cy.get("[data-cy=wallet-address]", { timeout: 8000 }).should("be.visible");
    cy.get("[data-cy=network-badge]").should("contain.text", "TESTNET");
  });

  it("persists the saved wallet record after connecting", () => {
    cy.connectWallet();
    cy.window().then((win) => {
      const raw = win.localStorage.getItem("aura_wallet_state");
      expect(raw).to.not.be.null;
      const parsed = JSON.parse(raw!);
      expect(parsed.type).to.equal("freighter");
      expect(parsed).to.have.property("address");
      expect(parsed.connected).to.equal(true);
    });
  });

  it("clears the saved wallet record after disconnecting", () => {
    cy.connectWallet();
    cy.disconnectWallet();
    cy.window().then((win) => {
      expect(win.localStorage.getItem("aura_wallet_state")).to.be.null;
    });
  });
});
