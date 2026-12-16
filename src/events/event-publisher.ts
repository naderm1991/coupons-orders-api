// What the rest of the app depends on: "publish this event". Not Kafka itself.
// Services inject EventPublisher; EventsModule decides which class is behind it:
// - KafkaEventPublisher when KAFKA_BROKERS is set,
// - NoopEventPublisher when it isn't (local dev without Kafka, e2e tests).
// Unit tests inject a jest mock. Same idea as binding an interface in a Laravel service provider.
export abstract class EventPublisher {
  /**
   * @param topic  Kafka topic, e.g. "product.created"
   * @param key    decides the partition: same key → same partition → kept in order
   * @param event  the payload, sent as JSON
   */
  abstract publish(topic: string, key: string, event: object): Promise<void>;
}
