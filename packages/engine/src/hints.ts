import type { EngineContext, EnginePlayer } from './types';

function revealStepSequence(ctx: EngineContext): string[] {
  const step = ctx.story.steps.find((s) => s.id === ctx.state.step_id);
  return step?.sequence && step.sequence.length > 0 ? step.sequence : ['culprit', 'timeline', 'secrets'];
}

/**
 * Case « À faire » (section 30) : une phrase à l'impératif qui dit au joueur quoi faire maintenant.
 * Le texte vient du Game Engine pour rester juste quel que soit le scénario.
 */
export function computeHint(ctx: EngineContext, actorPlayerId: string | null): string {
  const { state, story, players, votes } = ctx;
  const actor: EnginePlayer | undefined = players.find((p) => p.id === actorPlayerId);
  const playing = players.filter((p) => p.is_playing);
  const isHost = !!actor?.is_host;
  const min = story.players.min;

  switch (state.status) {
    case 'waiting':
      return isHost
        ? `Montre le QR code à tes amis. Il faut au moins ${min} joueurs pour lancer l'aventure.`
        : "Attends que l'hôte lance l'aventure. Ton rôle arrive dès que la tribu est au complet.";
    case 'ready':
      return isHost
        ? "Tout le monde est là. Lance l'aventure quand ta tribu est prête."
        : "Tout le monde est là. L'hôte va lancer l'aventure.";
    case 'paused':
      return isHost
        ? 'La partie est en pause. Reprends quand tout le monde est prêt.'
        : "La partie est en pause. Attends que l'hôte la reprenne.";
    case 'cancelled':
      return 'Cette partie est terminée. Tu peux rentrer et créer une nouvelle aventure.';
    case 'completed':
      return 'Partage la carte souvenir avec la tribu et découvre les distinctions.';
    case 'voting': {
      if (!actor) return 'Choisis la personne que tu soupçonnes.';
      const hasVoted = votes.some((v) => v.voter_player_id === actor.id);
      if (hasVoted) return "Ton vote est caché. Attends que tout le monde vote.";
      return 'Touche la personne que tu soupçonnes, puis confirme ton vote.';
    }
    case 'revealing': {
      const total = revealStepSequence(ctx).length;
      if (!isHost) return "Écoute l'hôte révéler la vérité devant tout le monde.";
      if (state.reveal_index === 0) return 'Révèle le coupable devant tout le monde.';
      if (state.reveal_index < total) return 'Affiche la suite de la vérité en touchant Suivant.';
      return "Lis l'histoire et les secrets, puis découvre le résultat.";
    }
    case 'in_progress': {
      const step = story.steps.find((s) => s.id === state.step_id);
      const phase = step?.phase;
      if (phase === 'discovery') {
        if (actor && actor.role_read) return 'Tu es prêt. Attends que les autres lisent leur rôle.';
        return 'Touche la carte, maintiens pour lire ton secret, puis confirme que tu es prêt.';
      }
      // investigation
      const allVoted = votes.length >= playing.length;
      if (isHost) {
        return allVoted
          ? 'Tout le monde a voté. Passe à la vérité.'
          : "Enquêtez ensemble. Demande au Sage si vous bloquez, ou ouvre le conseil quand vous êtes prêts.";
      }
      return 'Pose le téléphone et interroge chacun. Demande au Sage si tu bloques.';
    }
    default:
      return 'Continue l’aventure.';
  }
}
