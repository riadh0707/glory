package com.medacash.mobile;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Réseau local vers la machine Glory (commandes SOAP, événements).
        registerPlugin(FccNetPlugin.class);
        // Fichiers de MedaCash (réglages, ventes, catalogue…).
        registerPlugin(MedaStorePlugin.class);
        super.onCreate(savedInstanceState);
        // Pas de mode « bord à bord » : la page occupe exactement l'espace entre les barres
        // système (sinon les hauteurs « plein écran » de l'interface étaient fausses).
        // Échelle de la page fixée par la balise viewport (zoom automatique de l'interface,
        // comme le zoom d'Electron sous Windows : voir mobile/src/backend/bridge.ts).
        getBridge().getWebView().getSettings().setUseWideViewPort(true);
        getBridge().getWebView().getSettings().setLoadWithOverviewMode(false);
    }
}
