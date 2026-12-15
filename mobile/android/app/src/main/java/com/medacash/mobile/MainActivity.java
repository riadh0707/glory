package com.medacash.mobile;

import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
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
        // Échelle de la page fixée par la balise viewport.
        getBridge().getWebView().getSettings().setUseWideViewPort(true);
        getBridge().getWebView().getSettings().setLoadWithOverviewMode(false);

        // Bouton Retour : l'interface ferme d'abord un panneau, revient à l'écran
        // précédent ou à la Vente ; si elle n'a rien à faire, l'appli passe en
        // arrière-plan (sans se fermer : la caisse reste connectée).
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                getBridge().getWebView().evaluateJavascript(
                    "(function(){try{return window.__medacashBack ? window.__medacashBack() : false}catch(e){return false}})()",
                    value -> {
                        if (!"true".equals(value)) moveTaskToBack(true);
                    });
            }
        });
    }
}
