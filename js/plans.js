/** Plans et limites (valeurs provisoires, prix en Ariary). null = illimité. */
export const PLANS = {
  "essai": {
    "nom": "Essai gratuit",
    "prixAr": 0,
    "dureeJours": 14,
    "limites": {
      "evenements": 2,
      "billets": 200,
      "ia": 10,
      "agents": 2
    }
  },
  "starter": {
    "nom": "Starter",
    "prixAr": 40000,
    "limites": {
      "evenements": 5,
      "billets": 2000,
      "ia": 50,
      "agents": 5
    }
  },
  "pro": {
    "nom": "Pro",
    "prixAr": 120000,
    "limites": {
      "evenements": 20,
      "billets": 20000,
      "ia": 300,
      "agents": 20
    }
  },
  "business": {
    "nom": "Business",
    "prixAr": 300000,
    "limites": {
      "evenements": null,
      "billets": null,
      "ia": 2000,
      "agents": null
    }
  }
};
