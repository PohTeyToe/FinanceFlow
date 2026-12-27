package com.financeflow.transaction.model;

import java.time.Instant;
import java.time.temporal.ChronoUnit;

import jakarta.persistence.Column;
import jakarta.persistence.Embedded;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

/** A refusal must survive a restart without appearing in a statement or spending totals. */
@Entity
@Table(name = "money_refusals")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class MoneyRefusal {
    @Id
    @Column(length = 64)
    private String idempotencyKey;

    @Embedded
    private MoneyMove request;

    private int status;
    @Column(length = 500)
    private String message;
    private Instant refusedAt;

    public MoneyRefusal(String key, MoneyMove request, int status, String message) {
        this.idempotencyKey = key;
        this.request = request;
        this.status = status;
        this.message = message;
        this.refusedAt = Instant.now().truncatedTo(ChronoUnit.MICROS);
    }
}
